"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { Link, usePathname } from "@/i18n/navigation";
import { requestEmailOffer } from "@/lib/api";
import { useModalDialog } from "@/lib/dialog/use-modal-dialog";
import { TurnstileWidget, readTurnstileToken } from "./turnstile-widget";

const AGE_KEY = "nexum_age_gate_ok_v2";
const DISMISSED_KEY = "nexum_email_offer_dismissed_v1";
const REQUESTED_KEY = "nexum_email_offer_requested_v1";
const OPEN_DELAY_MS = 2_500;

function storageHas(kind: "localStorage" | "sessionStorage", key: string): boolean {
  try { return window[kind].getItem(key) === "1"; } catch { return false; }
}

function eligiblePath(pathname: string): boolean {
  return pathname === "/" || pathname === "/products" || pathname.startsWith("/products/") || pathname === "/bundles";
}

export function EmailOfferPopup() {
  const t = useTranslations("emailOffer");
  const pathname = usePathname();
  const activeLocale = useLocale();
  const locale = isStorefrontLocale(activeLocale) ? activeLocale : DEFAULT_STOREFRONT_LOCALE;
  const headingId = useId();
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(false);

  const close = useCallback(() => {
    setOpen(false);
    try { window.sessionStorage.setItem(DISMISSED_KEY, "1"); } catch { /* Private-mode storage may be unavailable. */ }
  }, []);

  useModalDialog({ open, mounted, onClose: close, overlayRef, panelRef });

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    let acceptedInThisMount = false;
    function schedule(): void {
      if (!eligiblePath(pathname) || timerRef.current !== null) return;
      if (!acceptedInThisMount && !storageHas("localStorage", AGE_KEY)) return;
      if (storageHas("localStorage", REQUESTED_KEY) || storageHas("sessionStorage", DISMISSED_KEY)) return;
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setOpen(true);
      }, OPEN_DELAY_MS);
    }
    function accepted(): void { acceptedInThisMount = true; schedule(); }
    schedule();
    window.addEventListener("nexum:age-accepted", accepted);
    return () => {
      window.removeEventListener("nexum:age-accepted", accepted);
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = null;
    };
  }, [pathname]);

  async function submit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const token = readTurnstileToken(event.currentTarget);
    if (token === null) {
      setError(true);
      return;
    }
    setBusy(true);
    setError(false);
    try {
      await requestEmailOffer({ email, locale, turnstileToken: token });
      try { window.localStorage.setItem(REQUESTED_KEY, "1"); } catch { /* Session still succeeds. */ }
      setSent(true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  if (!mounted || !open) return null;

  return createPortal(
    <div
      ref={overlayRef}
      className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto bg-[#080d1a]/65 p-3 backdrop-blur-sm sm:p-6"
      onMouseDown={(event) => { if (event.target === overlayRef.current) close(); }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        className="relative my-auto grid w-full max-w-[760px] overflow-hidden rounded-3xl bg-paper shadow-2xl outline-none md:grid-cols-[0.9fr_1.1fr]"
      >
        <button type="button" onClick={close} aria-label={t("close")} className="absolute right-4 top-4 z-10 flex size-11 items-center justify-center rounded-full border border-line bg-paper text-ink transition hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-5"><path d="M5 5 19 19M19 5 5 19" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
        <div className="flex min-h-44 flex-col justify-between bg-[#202ad5] p-7 text-white sm:p-9 md:min-h-[440px]">
          <div className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-white/75">NEXUMLABS · {t("eyebrow")}</div>
          <div className="py-6"><span className="font-serif text-[6rem] leading-none sm:text-[7.5rem]">10%</span><p className="mt-2 max-w-48 text-base leading-relaxed text-white/85">{t("sideNote")}</p></div>
          <span className="font-mono text-xs uppercase tracking-widest text-white/65">{t("firstPurchase")}</span>
        </div>
        <div className="flex flex-col justify-center p-7 sm:p-10 md:p-12">
          {sent ? (
            <div role="status" aria-live="polite">
              <span className="mb-4 flex size-11 items-center justify-center rounded-full bg-accent/10 text-accent">✓</span>
              <h2 id={headingId} className="text-3xl font-semibold tracking-tight text-ink">{t("successHeading")}</h2>
              <p className="mt-3 leading-relaxed text-muted">{t("successBody")}</p>
              <button type="button" onClick={close} className="mt-7 min-h-11 rounded-full bg-accent px-6 font-medium text-white transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{t("done")}</button>
            </div>
          ) : (
            <>
              <h2 id={headingId} className="max-w-sm text-3xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl">{t("heading")}</h2>
              <p className="mt-4 max-w-sm leading-relaxed text-muted">{t("body")}</p>
              <form onSubmit={(event) => void submit(event)} className="mt-7 space-y-4">
                <div>
                  <label htmlFor="offer-email" className="mb-2 block text-sm font-medium text-ink">{t("emailLabel")}</label>
                  <input id="offer-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder={t("placeholder")} className="min-h-12 w-full rounded-xl border border-line bg-paper px-4 text-base text-ink placeholder:text-muted2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" />
                </div>
                <TurnstileWidget />
                {error && <p role="alert" className="text-sm text-red-600">{t("error")}</p>}
                <button type="submit" disabled={busy} className="min-h-12 w-full rounded-xl bg-accent px-5 font-semibold text-white transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50">{busy ? t("sending") : t("submit")}</button>
              </form>
              <p className="mt-4 text-xs leading-relaxed text-muted">{t("finePrint")} <Link href="/privacy" onClick={close} className="underline underline-offset-2 hover:text-ink">{t("privacy")}</Link></p>
              <p className="mt-3 text-xs leading-relaxed text-muted2">{t("codeRule")}</p>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
