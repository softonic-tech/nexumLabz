"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { useLocale } from "next-intl";
import type { Locale } from "@nexum/contracts";
import { localeDestination } from "@/lib/locale-destination";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { LanguageFlag } from "@/components/language-flag";
import { AGE_ACCEPTED_EVENT, AGE_GATE_STORAGE_KEY } from "@/lib/age-gate";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import fr from "../../messages/fr.json";
import nl from "../../messages/nl.json";

/**
 * The mandatory entrance: language choice + age confirmation, shown once per
 * browser before anything else on the site is usable.
 *
 * THE NOVEMBER 2026 REDESIGN (client feedback, roadmap NX-08), modelled on the
 * reference the client sent (mypept.eu): the site stays visible but BLURRED
 * behind a centred card with the logo, a short research-use statement, the
 * language as four FLAG TILES (no dropdown), the 18+ question as Yes/No, and
 * an Enter button that only works once both are answered. The copy follows
 * the tile the visitor picks, live, so a Spanish speaker reads the gate in
 * Spanish before entering — and entering takes them to that language.
 *
 * WHY LOCALSTORAGE, NOT THE COOKIE THE CART TOKEN USES. `cart-token.ts`
 * deliberately chose a cookie because a server component needs to read it.
 * Nothing server-side ever needs to know whether this gate has been passed —
 * it is purely a client-side UI question — so `localStorage` is the simpler,
 * correct choice here.
 *
 * WHY THIS RESOLVES ON THE CLIENT, LIKE `UnverifiedBanner`. Every catalogue
 * route is ISR, and the root layout deliberately never resolves anything
 * per-visitor server-side — see that component's own note. `accepted` starts
 * `undefined` ("not checked yet"), which renders nothing on both the server
 * and the very first client render, and only becomes `true`/`false` once the
 * effect below has read `localStorage`. Because that transition can only ever
 * happen on the client, `createPortal` is never reached during SSR.
 *
 * WHY THIS IS STRICTER THAN `CartDrawer`. Escape and a scrim click both close
 * that drawer — a mandatory gate that either dismissed would not be mandatory.
 * The tab trap below keeps focus inside the card, with no Escape branch.
 */

/** Where a visitor who is not 18 is sent. Off this site, deliberately. */
const EXIT_URL = "https://www.google.com";

/** The tiles, in the order the client listed them. */
export const AGE_GATE_LANGUAGES: readonly Locale[] = ["fr", "nl", "en", "es"];

/**
 * Only the `ageGate` slice of each catalog. Read as a property of the JSON's
 * default import so the bundler can drop the rest of each catalog from this
 * client component — importing the four whole catalogs would ship every
 * string of the site four times to every first visitor.
 */
const COPY = { es: es.ageGate, en: en.ageGate, fr: fr.ageGate, nl: nl.ageGate } as const;

type GateCopy = (typeof COPY)[Locale];

function languageName(copy: GateCopy, locale: Locale): string {
  switch (locale) {
    case "es":
      return copy.spanish;
    case "en":
      return copy.english;
    case "fr":
      return copy.french;
    case "nl":
      return copy.dutch;
  }
}

/** Only what Tab can actually reach — a radio tile out of the roving order is not a stop. */
const FOCUSABLE_SELECTOR = ['a[href]:not([tabindex="-1"])', 'button:not([disabled]):not([tabindex="-1"])'].join(",");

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

/** Arrow-key movement inside a radio group: wraps, and both axes work. */
function nextIndex(key: string, current: number, length: number): number | null {
  if (key === "ArrowRight" || key === "ArrowDown") return (current + 1) % length;
  if (key === "ArrowLeft" || key === "ArrowUp") return (current - 1 + length) % length;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return null;
}

export function AgeGate() {
  const locale = useLocale();
  const initialLocale: Locale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const pathname = usePathname();
  const router = useRouter();
  const titleId = useId();
  const bodyId = useId();
  const languageLabelId = useId();
  const ageLabelId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const languageRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const yesRef = useRef<HTMLButtonElement | null>(null);
  const noRef = useRef<HTMLButtonElement | null>(null);

  const [accepted, setAccepted] = useState<boolean | undefined>(undefined);
  const [selectedLocale, setSelectedLocale] = useState<Locale>(initialLocale);
  const [isAdult, setIsAdult] = useState<boolean | null>(null);
  const copy = COPY[selectedLocale];

  useEffect(() => {
    setAccepted(readAccepted());
  }, []);

  const open = accepted === false;

  /** Focus the panel the moment it appears, so a screen reader announces it. */
  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
  }, [open]);

  /** The tab trap only — no Escape branch: a mandatory gate has no dismiss path. */
  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: globalThis.KeyboardEvent): void {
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
   * The page behind, made inert. It stays VISIBLE — the blur over it is the
   * look the client asked for — but `aria-modal` alone is a promise several
   * screen readers still walk past, and a blurred page you can still click is
   * not behind a gate.
   */
  useEffect(() => {
    if (!open) return;
    const body = document.body;
    const panel = panelRef.current;
    const hidden: HTMLElement[] = [];

    for (const child of Array.from(body.children)) {
      if (!(child instanceof HTMLElement)) continue;
      // MUST exclude the gate's own portaled element: `inert` disables pointer
      // events and focus on the whole subtree, so a gate that marked itself
      // inert could not be answered.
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

  function handleLanguageKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const current = AGE_GATE_LANGUAGES.indexOf(selectedLocale);
    const next = nextIndex(event.key, current, AGE_GATE_LANGUAGES.length);
    const target = next === null ? undefined : AGE_GATE_LANGUAGES[next];
    if (next === null || target === undefined) return;
    event.preventDefault();
    setSelectedLocale(target);
    languageRefs.current[next]?.focus();
  }

  /** Yes/No is a two-radio group: arrows move between them and select, like any radio group. */
  function handleAgeKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const current = isAdult === false ? 1 : 0;
    const next = nextIndex(event.key, current, 2);
    if (next === null) return;
    event.preventDefault();
    setIsAdult(next === 0);
    (next === 0 ? yesRef : noRef).current?.focus();
  }

  function handleEnter(): void {
    if (isAdult !== true) return;
    try {
      window.localStorage.setItem(AGE_GATE_STORAGE_KEY, "1");
    } catch {
      // Could not persist — the gate will simply show again next visit. Still
      // let this visitor through now; that failure is not theirs to carry.
    }
    setAccepted(true);
    window.dispatchEvent(new Event(AGE_ACCEPTED_EVENT));
    if (selectedLocale !== locale) {
      // next-intl's router also writes the NEXT_LOCALE cookie, which is what
      // makes this choice stick on the visitor's next visit to `/`.
      router.replace(localeDestination(pathname, initialLocale, selectedLocale), { locale: selectedLocale });
    }
  }

  function handleExit(): void {
    window.location.href = EXIT_URL;
  }

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      tabIndex={-1}
      lang={selectedLocale}
      className="agegate"
      data-testid="age-gate"
    >
      <div className="agegate__card">
        <Image
          src="/logo.png"
          alt="Nexum Labs"
          width={1200}
          height={322}
          priority
          className="agegate__logo"
        />
        <span className="agegate__rule" aria-hidden="true" />

        <h1 id={titleId} className="agegate__title">
          {copy.heading}
        </h1>
        <p id={bodyId} className="agegate__body">
          {copy.body}
        </p>

        <p id={languageLabelId} className="agegate__label">
          {copy.languageLabel}
        </p>
        <div
          role="radiogroup"
          aria-labelledby={languageLabelId}
          className="agegate__languages"
          onKeyDown={handleLanguageKeyDown}
        >
          {AGE_GATE_LANGUAGES.map((option, index) => {
            const checked = option === selectedLocale;
            return (
              <button
                key={option}
                ref={(element) => {
                  languageRefs.current[index] = element;
                }}
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={checked ? 0 : -1}
                lang={option}
                className="agegate__language"
                onClick={() => setSelectedLocale(option)}
              >
                <LanguageFlag locale={option} className="agegate__flag" />
                <span>{languageName(copy, option)}</span>
              </button>
            );
          })}
        </div>

        <p id={ageLabelId} className="agegate__label">
          {copy.ageQuestion}
        </p>
        <div
          role="radiogroup"
          aria-labelledby={ageLabelId}
          className="agegate__age"
          onKeyDown={handleAgeKeyDown}
        >
          <button
            ref={yesRef}
            type="button"
            role="radio"
            aria-checked={isAdult === true}
            tabIndex={isAdult === false ? -1 : 0}
            className="agegate__choice"
            onClick={() => setIsAdult(true)}
          >
            {copy.yes}
          </button>
          <button
            ref={noRef}
            type="button"
            role="radio"
            aria-checked={isAdult === false}
            tabIndex={isAdult === false ? 0 : -1}
            className="agegate__choice"
            onClick={() => setIsAdult(false)}
          >
            {copy.no}
          </button>
        </div>

        {isAdult === false && (
          <p className="agegate__underage" role="alert">
            {copy.underage}{" "}
            <button type="button" onClick={handleExit}>
              {copy.exit}
            </button>
          </p>
        )}

        <button
          type="button"
          className="agegate__enter"
          onClick={handleEnter}
          disabled={isAdult !== true}
        >
          {copy.enter}
        </button>

        <p className="agegate__legal">
          {copy.legalPrefix}{" "}
          <Link href="/terms" locale={selectedLocale}>
            {copy.termsLink}
          </Link>
          .
        </p>
      </div>
    </div>,
    document.body,
  );
}
