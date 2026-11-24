"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import type { CategoryListItem, Locale } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, STOREFRONT_LOCALES, isStorefrontLocale } from "@nexum/i18n";
import { localeDestination } from "@/lib/locale-destination";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { AccountControl, type StoreViewer } from "@/components/account-control";
import { LanguageFlag } from "@/components/language-flag";
import { categoryName } from "@/lib/catalog/view";
import { useModalDialog } from "@/lib/dialog/use-modal-dialog";

/** The internal "bundles" category has its own nav entry (Packs), so it is not listed twice. */
const BUNDLES_CATEGORY_SLUG = "bundles";

export interface MenuDrawerProps {
  readonly open: boolean;
  /** Called for Escape, the scrim, the close button and any link that navigates. */
  readonly onClose: () => void;
  readonly categories: readonly CategoryListItem[];
  readonly viewer: StoreViewer | null;
  readonly viewerPending: boolean;
  readonly accountHref: string | null;
}

/**
 * The site menu, as a panel sliding in from the LEFT — the hamburger's half of
 * the header the client asked for (hamburger left, logo centred, search and
 * cart right; roadmap NX-09, modelled on optima-labs.eu).
 *
 * It holds everything the old inline nav held — the pages, the language
 * switch, the account control — plus the category list, so the bar itself
 * can stay three uncluttered columns on every screen size.
 *
 * Same mechanics as `CartDrawer` (portal, focus capture and return, Tab trap,
 * Escape, inert page, scroll lock) through the shared `useModalDialog` hook.
 */
export function MenuDrawer({
  open,
  onClose,
  categories,
  viewer,
  viewerPending,
  accountHref,
}: MenuDrawerProps) {
  const tc = useTranslations("common");
  const rawLocale = useLocale();
  const locale: Locale = isStorefrontLocale(rawLocale) ? rawLocale : DEFAULT_STOREFRONT_LOCALE;
  const pathname = usePathname();
  const router = useRouter();
  const titleId = useId();
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // `createPortal` needs a real `document`; the drawer is never open during
  // the server render, so one mount flag is the whole SSR story.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  useModalDialog({ open, mounted, onClose, overlayRef, panelRef });

  if (!mounted || !open) return null;

  const listedCategories = categories.filter(
    (category) => category.slug !== BUNDLES_CATEGORY_SLUG && category.productCount > 0,
  );

  function switchLocale(next: Locale): void {
    onClose();
    router.replace(localeDestination(pathname, locale, next), { locale: next });
  }

  return createPortal(
    <div ref={overlayRef} className="menu-drawer">
      {/* Decorative: it duplicates the close button and Escape. */}
      <div aria-hidden="true" onClick={onClose} className="menu-drawer__scrim" />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="menu-drawer__panel"
      >
        <div className="menu-drawer__head">
          <h2 id={titleId} className="menu-drawer__title">
            {tc("menu")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={tc("closeMenu")}
            className="menu-drawer__close"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <nav aria-label={tc("primaryNav")} className="menu-drawer__section">
          <p className="menu-drawer__label">{tc("menuShop")}</p>
          <ul className="menu-drawer__links">
            <li>
              <Link href="/products" onClick={onClose}>
                {tc("nav.products")}
              </Link>
            </li>
            <li>
              <Link href="/bundles" onClick={onClose}>
                {tc("nav.bundles")}
              </Link>
            </li>
            <li>
              <Link href="/coa" onClick={onClose}>
                {tc("nav.coa")}
              </Link>
            </li>
            <li>
              <Link href="/faq" onClick={onClose}>
                {tc("nav.faq")}
              </Link>
            </li>
            <li>
              <Link href="/blog" onClick={onClose}>
                {tc("nav.blog")}
              </Link>
            </li>
            <li>
              <Link href="/contact" onClick={onClose}>
                {tc("nav.contact")}
              </Link>
            </li>
          </ul>
        </nav>

        {listedCategories.length > 0 && (
          <div className="menu-drawer__section">
            <p className="menu-drawer__label">{tc("menuCategories")}</p>
            <ul className="menu-drawer__links menu-drawer__links--small">
              {listedCategories.map((category) => (
                <li key={category.slug}>
                  <Link href={`/categories/${category.slug}`} onClick={onClose}>
                    {categoryName(category, locale)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="menu-drawer__section">
          <p className="menu-drawer__label">{tc("menuLanguage")}</p>
          <div role="group" aria-label={tc("switchLanguage")} className="menu-drawer__languages">
            {STOREFRONT_LOCALES.map((option) => (
              <button
                key={option}
                type="button"
                lang={option}
                aria-current={option === locale ? "true" : undefined}
                className="menu-drawer__language"
                onClick={() => switchLocale(option)}
              >
                <LanguageFlag locale={option} />
                <span>{tc(`languages.${option}`)}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="menu-drawer__section menu-drawer__account">
          <p className="menu-drawer__label">{tc("menuAccount")}</p>
          <AccountControl
            viewer={viewer}
            pending={viewerPending}
            accountHref={accountHref}
            onNavigate={onClose}
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}
