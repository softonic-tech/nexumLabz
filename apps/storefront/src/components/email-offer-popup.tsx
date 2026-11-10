"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { Link, usePathname } from "@/i18n/navigation";
import { requestEmailOffer } from "@/lib/api";
import { useModalDialog } from "@/lib/dialog/use-modal-dialog";
import { TurnstileWidget, readTurnstileToken } from "./turnstile-widget";
import { AGE_ACCEPTED_EVENT, hasAcceptedAgeGate } from "@/lib/age-gate";
import { CONSENT_DECIDED_EVENT, readConsent } from "@/lib/analytics/consent";
import { consentTrackersConfigured } from "@/lib/analytics/trackers";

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

  // Waits for the age gate AND the cookie banner. The banner sits under this
  // modal, which makes it inert: opened first, the popup leaves "accept"
  // unclickable, and a visitor who never accepts is invisible to GA4 and the
  // TikTok pixel. With no cookie-setting tracker there is no banner to wait for.
  useEffect(() => {
    let acceptedInThisMount = false;
    let decidedInThisMount = false;
    function schedule(): void {
      if (!eligiblePath(pathname) || timerRef.current !== null) return;
      if (!acceptedInThisMount && !hasAcceptedAgeGate()) return;
      if (consentTrackersConfigured() && !decidedInThisMount && readConsent() === null) return;
      if (storageHas("localStorage", REQUESTED_KEY) || storageHas("sessionStorage", DISMISSED_KEY)) return;
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setOpen(true);
      }, OPEN_DELAY_MS);
    }
    function accepted(): void { acceptedInThisMount = true; schedule(); }
    function decided(): void { decidedInThisMount = true; schedule(); }
    schedule();
    window.addEventListener(AGE_ACCEPTED_EVENT, accepted);
    window.addEventListener(CONSENT_DECIDED_EVENT, decided);
    return () => {
      window.removeEventListener(AGE_ACCEPTED_EVENT, accepted);
      window.removeEventListener(CONSENT_DECIDED_EVENT, decided);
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
      className="fixed inset-0 z-[110] flex items-start justify-center overflow-y-auto bg-[#080d1a]/65 p-3 pt-4 backdrop-blur-sm sm:items-center sm:p-6"
      onMouseDown={(event) => { if (event.target === overlayRef.current) close(); }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        className="relative my-auto grid max-h-[calc(100dvh-2rem)] w-full max-w-[760px] grid-cols-1 overflow-y-auto rounded-2xl bg-paper shadow-2xl outline-none sm:rounded-3xl md:grid-cols-[0.9fr_1.1fr]"
      >
        <button type="button" onClick={close} aria-label={t("close")} className="absolute right-3 top-3 z-10 flex size-11 items-center justify-center rounded-full border border-line bg-paper text-ink transition hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:right-4 sm:top-4">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-5"><path d="M5 5 19 19M19 5 5 19" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
        <div className="flex items-center justify-between gap-3 bg-[#202ad5] py-4 pl-5 pr-16 text-white md:min-h-[440px] md:flex-col md:items-stretch md:justify-between md:p-9">
          <div className="min-w-0 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-white/75 sm:text-xs sm:tracking-[0.22em] md:tracking-[0.22em]">NEXUMLABS · {t("eyebrow")}</div>
          <div className="shrink-0 md:py-6"><span className="font-serif text-5xl leading-none sm:text-6xl md:text-[7.5rem]">10%</span><p className="mt-2 hidden max-w-48 text-base leading-relaxed text-white/85 md:block">{t("sideNote")}</p></div>
          <span className="hidden font-mono text-xs uppercase tracking-widest text-white/65 md:block">{t("firstPurchase")}</span>
        </div>
        <div className="flex flex-col justify-center p-5 sm:p-8 md:p-12">
          {sent ? (
            <div role="status" aria-live="polite">
              <span className="mb-4 flex size-11 items-center justify-center rounded-full bg-accent/10 text-accent">✓</span>
              <h2 id={headingId} className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{t("successHeading")}</h2>
              <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">{t("successBody")}</p>
              <button type="button" onClick={close} className="mt-6 min-h-11 rounded-full bg-accent px-6 font-medium text-white transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{t("done")}</button>
            </div>
          ) : (
            <>
              <h2 id={headingId} className="max-w-sm text-2xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl">{t("heading")}</h2>
              <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted sm:mt-4 sm:text-base">{t("body")}</p>
              <form onSubmit={(event) => void submit(event)} className="mt-5 space-y-3 sm:mt-7 sm:space-y-4">
                <div>
                  <label htmlFor="offer-email" className="mb-2 block text-sm font-medium text-ink">{t("emailLabel")}</label>
                  <input id="offer-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder={t("placeholder")} className="min-h-11 w-full rounded-xl border border-line bg-paper px-4 text-base text-ink placeholder:text-muted2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-12" />
                </div>
                <TurnstileWidget />
                {error && <p role="alert" className="text-sm text-red-600">{t("error")}</p>}
                <button type="submit" disabled={busy} className="min-h-11 w-full rounded-xl bg-accent px-5 text-sm font-semibold text-white transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 sm:min-h-12 sm:text-base">{busy ? t("sending") : t("submit")}</button>
              </form>
              <p className="mt-3 text-xs leading-relaxed text-muted">{t("finePrint")} <Link href="/privacy" onClick={close} className="underline underline-offset-2 hover:text-ink">{t("privacy")}</Link></p>
              <p className="mt-2 text-xs leading-relaxed text-muted2">{t("codeRule")}</p>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
