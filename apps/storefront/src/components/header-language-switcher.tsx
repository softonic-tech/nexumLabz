"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { DEFAULT_STOREFRONT_LOCALE, STOREFRONT_LOCALES, isStorefrontLocale } from "@nexum/i18n";
import type { Locale } from "@nexum/contracts";
import { localeDestination } from "@/lib/locale-destination";
import { usePathname, useRouter } from "@/i18n/navigation";
import { LanguageFlag } from "@/components/language-flag";

/**
 * The desktop bar's language control (client request, 2026-11-03: "en la otra
 * parte seleccionar idioma, búsqueda y carrito"): the current flag and code,
 * opening a short list of the four languages.
 *
 * A DISCLOSURE, NOT A MENU WIDGET. The options are plain buttons in a list
 * that a Tab reaches in order; the ARIA `menu` role would promise arrow-key
 * behaviour this does not need for four items. Escape and a click anywhere
 * else close it, and Escape hands focus back to the toggle.
 *
 * Desktop only, by CSS — on a phone the same choice lives in the menu drawer,
 * which this deliberately does not replace.
 */
export function HeaderLanguageSwitcher() {
  const tc = useTranslations("common");
  const rawLocale = useLocale();
  const locale: Locale = isStorefrontLocale(rawLocale) ? rawLocale : DEFAULT_STOREFRONT_LOCALE;
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const listId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent): void {
      if (rootRef.current !== null && event.target instanceof Node && !rootRef.current.contains(event.target)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function choose(next: Locale): void {
    setOpen(false);
    if (next !== locale) router.replace(localeDestination(pathname, locale, next), { locale: next });
  }

  return (
    <div ref={rootRef} className="header-lang">
      <button
        ref={toggleRef}
        type="button"
        className="header-lang__toggle"
        aria-label={`${tc("switchLanguage")}: ${tc(`languages.${locale}`)}`}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
      >
        <LanguageFlag locale={locale} />
        <span className="header-lang__code" aria-hidden="true">
          {locale.toUpperCase()}
        </span>
        <svg className="header-lang__chevron" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <ul id={listId} className="header-lang__list" aria-label={tc("switchLanguage")}>
          {STOREFRONT_LOCALES.map((option) => (
            <li key={option}>
              <button
                type="button"
                lang={option}
                aria-current={option === locale ? "true" : undefined}
                className="header-lang__option"
                onClick={() => choose(option)}
              >
                <LanguageFlag locale={option} />
                <span>{tc(`languages.${option}`)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
