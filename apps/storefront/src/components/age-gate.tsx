"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { useLocale } from "next-intl";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { DEFAULT_STOREFRONT_LOCALE, STOREFRONT_LOCALES, isStorefrontLocale } from "@nexum/i18n";
import { AGE_ACCEPTED_EVENT, AGE_GATE_STORAGE_KEY } from "@/lib/age-gate";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import fr from "../../messages/fr.json";
import nl from "../../messages/nl.json";

/**
 * The mandatory age + terms gate, shown once per browser before anything else
 * on the site is usable.
 *
 * WHY LOCALSTORAGE, NOT THE COOKIE THE CART TOKEN USES. `cart-token.ts`
 * deliberately chose a cookie because a server component needs to read it.
 * Nothing server-side ever needs to know whether this gate has been passed —
 * it is purely a client-side UI question — so `localStorage` is the simpler,
 * correct choice here, and this is its first use anywhere in this app.
 *
 * WHY THIS RESOLVES ON THE CLIENT, LIKE `UnverifiedBanner`. Every catalogue
 * route is ISR, and the root layout deliberately never resolves anything
 * per-visitor server-side — see that component's own note. `accepted` starts
 * `undefined` ("not checked yet"), which renders nothing on both the server
 * and the very first client render, and only becomes `true`/`false` once the
 * effect below has read `localStorage`. Because that transition can only ever
 * happen on the client, `createPortal` is never reached during SSR — unlike
 * `CartDrawer`, which needs a separate `mounted` flag because ITS `open` prop
 * can already be true on a client render before any effect fires.
 *
 * WHY THIS IS STRICTER THAN `CartDrawer`. Escape and a scrim click both close
 * that drawer — a mandatory gate that either dismissed would not be mandatory.
 * The tab trap below is adapted from `CartDrawer`'s (this app has no shared
 * dialog primitive; see that file's own note on why it is hand-built), with
 * the Escape-to-close branch removed rather than reused.
 */


/** Where "Salir" sends a visitor who declines. Off this site, deliberately. */
const EXIT_URL = "https://www.google.com";

const FOCUSABLE_SELECTOR = ["a[href]", "button:not([disabled])", "select:not([disabled])"].join(",");

function focusableWithin(panel: HTMLElement): readonly HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
}

function readAccepted(): boolean {
  try {
    return window.localStorage.getItem(AGE_GATE_STORAGE_KEY) === "1";
  } catch {
    // Storage disabled or unavailable (private browsing, quota, policy). Fails
    // open to "not accepted yet" rather than throwing — the gate still shows,
    // it just cannot remember the answer for next time.
    return false;
  }
}

export function AgeGate() {
  const locale = useLocale();
  const messages = { es, en, fr, nl } as const;
  const initialLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const pathname = usePathname();
  const router = useRouter();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);

  const [accepted, setAccepted] = useState<boolean | undefined>(undefined);
  const [selectedLocale, setSelectedLocale] = useState<string>(initialLocale);
  const language = isStorefrontLocale(selectedLocale) ? selectedLocale : initialLocale;
  const copy = messages[language].ageGate;

  useEffect(() => {
    setAccepted(readAccepted());
  }, []);

  const open = accepted === false;

  /** Focus the panel the moment it appears, so a screen reader announces it. */
  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
  }, [open]);

  /**
   * The tab trap only — no Escape branch. See the file's own note on why this
   * must not be dismissible the way `CartDrawer`'s Escape handling is.
   */
  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key !== "Tab") return;

      const panel = panelRef.current;
      if (panel === null) return;

      const focusable = focusableWithin(panel);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (first === undefined || last === undefined) {
        event.preventDefault();
        panel.focus();
        return;
      }

      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !panel.contains(active)) {
          event.preventDefault();
          last.focus();
        }
        return;
      }
      if (active === last || !panel.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open]);

  /**
   * The page behind, made inert — same mechanism `CartDrawer` uses and the
   * same reasoning: `aria-modal` alone is a promise several screen readers
   * still walk past. No scrim click handler exists to skip, because there is
   * no dismiss path here at all.
   */
  useEffect(() => {
    if (!open) return;
    const body = document.body;
    const panel = panelRef.current;
    const hidden: HTMLElement[] = [];

    for (const child of Array.from(body.children)) {
      if (!(child instanceof HTMLElement)) continue;
      // MUST exclude the gate's own portaled element — `CartDrawer`'s version
      // of this loop does the same for its overlay. Without this guard the
      // gate marks ITSELF inert: not just hidden from a screen reader, but
      // non-interactive, since `inert` disables pointer events and focus on
      // its whole subtree. A gate that cannot be clicked is not a gate.
      if (panel !== null && child.contains(panel)) continue;
      if (child.hasAttribute("aria-hidden") || child.hasAttribute("inert")) continue;
      child.setAttribute("aria-hidden", "true");
      child.setAttribute("inert", "");
      hidden.push(child);
    }

    const previousOverflow = body.style.overflow;
    body.style.overflow = "hidden";

    return () => {
      for (const element of hidden) {
        element.removeAttribute("aria-hidden");
        element.removeAttribute("inert");
      }
      body.style.overflow = previousOverflow;
    };
  }, [open]);

  if (!open) return null;

  function handleEnter(): void {
    const nextLocale = STOREFRONT_LOCALES.find((supported) => supported === selectedLocale);
    if (nextLocale === undefined) return;
    try {
      window.localStorage.setItem(AGE_GATE_STORAGE_KEY, "1");
    } catch {
      // Could not persist — the gate will simply show again next visit. Still
      // let this visitor through now; that failure is not theirs to carry.
    }
    setAccepted(true);
    window.dispatchEvent(new Event(AGE_ACCEPTED_EVENT));
    if (nextLocale !== locale) {
      router.replace(pathname, { locale: nextLocale });
    }
  }

  function handleExit(): void {
    window.location.href = EXIT_URL;
  }

  // The overlay IS the dialog panel — a single full-bleed surface, not a
  // scrim behind a cornered card, matching the reference's own full-screen
  // treatment. `--dark`/`--on-dark` are the site's own dark palette, already
  // used by the footer that carries this same disclaimer copy today.
  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[var(--dark)] px-6 py-12 text-[var(--on-dark)] outline-none"
    >
      <div className="w-full max-w-md text-center">
        <Image
          src="/logo.png"
          alt="NexumLabs"
          width={1240}
          height={270}
          className="brand__logo brand__logo--on-dark mx-auto"
        />

        <p className="mt-6 text-xs font-medium uppercase tracking-widest text-[var(--on-dark-muted)]">
          {copy.eyebrow}
        </p>

        <h1 id={titleId} className="mt-3 text-2xl font-semibold">
          {copy.heading}
        </h1>

        <p className="mt-4 text-sm leading-relaxed text-[var(--on-dark-muted)]">
          {copy.body} <Link href="/terms" locale={language}>{copy.termsLink}</Link>.
        </p>

        <label htmlFor="site-language" className="mt-7 block text-left text-sm font-medium">
          {copy.languageLabel}
        </label>
        <select
          id="site-language"
          required
          value={selectedLocale}
          onChange={(event) => setSelectedLocale(event.currentTarget.value)}
          className="mt-2 block w-full rounded border border-[var(--dark-line)] bg-[var(--dark)] px-4 py-3 text-sm text-[var(--on-dark)] outline-none focus:border-[var(--accent-bright)] focus:ring-2 focus:ring-[var(--accent-bright)]"
        >
          <option value="" disabled>
            {copy.languagePlaceholder}
          </option>
          <option value="es">{copy.spanish}</option>
          <option value="en">{copy.english}</option>
          <option value="fr">{copy.french}</option>
          <option value="nl">{copy.dutch}</option>
        </select>

        <button
          type="button"
          onClick={handleEnter}
          disabled={!STOREFRONT_LOCALES.some((supported) => supported === selectedLocale)}
          className="mt-8 block w-full rounded bg-white px-6 py-3 text-sm font-medium text-[var(--dark)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {copy.enter}
        </button>

        <button
          type="button"
          onClick={handleExit}
          className="mt-3 block w-full rounded border border-[var(--dark-line)] px-6 py-3 text-sm font-medium text-[var(--on-dark)] transition hover:border-[var(--on-dark-muted)]"
        >
          {copy.exit}
        </button>
      </div>
    </div>,
    document.body,
  );
}
