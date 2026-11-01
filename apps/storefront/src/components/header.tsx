"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { useCart } from "@/components/cart-provider";
import { CartDrawer } from "@/components/cart-drawer";
import { accountUrl } from "@/lib/account";
import { AccountControl, type StoreViewer } from "@/components/account-control";
import { asArray } from "@/lib/messages";
import { SESSION_CHANGED_EVENT } from "@/lib/session/session-changed";
import type { Locale } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, STOREFRONT_LOCALES, isStorefrontLocale } from "@nexum/i18n";

function IconCart() {
  return (
    <svg
      className="header__cart-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="9" cy="20" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="18" cy="20" r="1.4" fill="currentColor" stroke="none" />
      <path d="M2.5 3h2.4l2.1 12.2a2 2 0 0 0 2 1.65h8.6a2 2 0 0 0 1.96-1.6l1.44-7.4H6.1" />
    </svg>
  );
}

function IconSearch() {
  return (
    <svg
      className="header__search-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

/**
 * Hamburger glyph for `menu-btn`. The button had no icon at all before — just
 * the text label — which was fine at desktop width but left it with no way
 * to shrink to an icon on mobile the way the cart button can (see
 * `.menu-btn__label` below, and the mobile fit fix in globals.css).
 */
function IconMenu() {
  return (
    <svg
      className="menu-btn__icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 6h18M3 12h18M3 18h18" />
    </svg>
  );
}

type SiteLocale = Locale;

/** Small, self-contained country flag artwork. The adjacent language name is the accessible label. */
function LanguageFlag({ locale }: { readonly locale: SiteLocale }) {
  if (locale === "es") {
    return (
      <svg viewBox="0 0 24 16" className="language-flag" aria-hidden="true">
        <path fill="#AA151B" d="M0 0h24v16H0z" />
        <path fill="#F1BF00" d="M0 4h24v8H0z" />
      </svg>
    );
  }
  if (locale === "nl") {
    return (
      <svg viewBox="0 0 24 16" className="language-flag" aria-hidden="true">
        <path fill="#21468B" d="M0 0h24v16H0z" />
        <path fill="#fff" d="M0 0h24v10.667H0z" />
        <path fill="#AE1C28" d="M0 0h24v5.333H0z" />
      </svg>
    );
  }
  if (locale === "fr") {
    return (
      <svg viewBox="0 0 24 16" className="language-flag" aria-hidden="true">
        <path fill="#ED2939" d="M16 0h8v16h-8z" />
        <path fill="#fff" d="M8 0h8v16H8z" />
        <path fill="#002395" d="M0 0h8v16H0z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 16" className="language-flag" aria-hidden="true">
      <path fill="#012169" d="M0 0h24v16H0z" />
      <path stroke="#fff" strokeWidth="4" d="m0 0 24 16M24 0 0 16" />
      <path stroke="#C8102E" strokeWidth="1.5" d="m0 0 24 16M24 0 0 16" />
      <path stroke="#fff" strokeWidth="6" d="M12 0v16M0 8h24" />
      <path stroke="#C8102E" strokeWidth="2.5" d="M12 0v16M0 8h24" />
    </svg>
  );
}

/**
 * The longest search term the products endpoint accepts
 * (`search: z.string().max(120)` in `productListQuerySchema`). Enforced here
 * too so a shopper who pastes something huge sees the field simply stop
 * accepting characters, rather than typing a query that the server then
 * rejects after a round trip.
 */
const SEARCH_MAX_LENGTH = 120;

/**
 * `GET /api/auth/session`, validated at the boundary.
 *
 * `.nullable()` on `viewer` is the anonymous answer and is a real, expected
 * value — not a parse failure.
 */
const sessionResponseSchema = z.object({
  viewer: z
    .object({ firstName: z.string().nullable(), email: z.string() })
    .nullable(),
});

export interface HeaderProps {
  /**
   * The signed-in customer, when a caller already knows.
   *
   * NOT SUPPLIED BY THE LAYOUT ANY MORE, and that is the fix for a real bug
   * rather than a tidy-up. Every catalogue route is ISR, so the layout's render
   * is produced once and served to everyone — a viewer resolved there was baked
   * into shared HTML, which is why a signed-in customer kept seeing "Sign in".
   * Worse, the reverse could cache one customer's name for strangers.
   *
   * It survives as an optional prop because tests and any future
   * genuinely-per-request route can still pass a known viewer and skip the
   * round trip below.
   */
  readonly viewer?: StoreViewer | null;
}

export function Header({ viewer = null }: HeaderProps) {
  const tc = useTranslations("common");
  const tm = useTranslations("marquee");
  const { itemCount } = useCart();
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const languageSwitcherRef = useRef<HTMLDivElement | null>(null);
  const languageTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [searchValue, setSearchValue] = useState("");

  // Stable, so the drawer's document-level key listener is registered once
  // rather than torn down and re-added on every header render.
  const closeCart = useCallback(() => {
    setCartOpen(false);
  }, []);

  /**
   * ALWAYS A REAL NAVIGATION, even when already on `/products`.
   *
   * The category pills next to this box deliberately avoid the router (see
   * `ProductCatalog`'s own comment) so a fast, local interaction doesn't
   * re-fetch the page it's already looking at. The header's search box isn't
   * that: it has to work from ANY page (home, a product page, a category
   * page), so there is no "already loaded" state to preserve — a real
   * navigation to the results page is the correct behaviour here, not a
   * shortcut being skipped.
   */
  function submitSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = searchValue.trim();
    if (query.length === 0) return;
    router.push(`/products?q=${encodeURIComponent(query)}`);
    setSearchOpen(false);
    close();
  }

  /**
   * The session, resolved on the CLIENT because the document is cached.
   *
   * `undefined` is a third state and it is load-bearing: it means "not asked
   * yet", and it is what the cached HTML renders. Collapsing it into `null`
   * would make every page flash "Sign in" at a signed-in customer before
   * correcting itself, which is the same wrong answer as the bug, just briefer.
   *
   * A caller that already knows (a test, a dynamic route) passes `viewer` and
   * this never runs.
   */
  const [fetched, setFetched] = useState<StoreViewer | null | undefined>(
    viewer === null ? undefined : viewer,
  );

  const resolve = useCallback(
    async (signal: AbortSignal): Promise<StoreViewer | null> => {
      const response = await fetch("/api/auth/session", {
        credentials: "same-origin",
        signal,
      });

      if (!response.ok) {
        return null;
      }

      // PARSED, NOT ASSERTED. `response.json()` is typed `any`, and this is a
      // browser-facing boundary like any other — the shape has to be earned at
      // runtime rather than claimed. A malformed body degrades to anonymous.
      const parsed = sessionResponseSchema.safeParse(await response.json());
      return parsed.success ? parsed.data.viewer : null;
    },
    [],
  );

  useEffect(() => {
    if (viewer !== null) {
      return;
    }

    // The cookie is httpOnly, so the identity can only come from the server.
    const controller = new AbortController();

    const run = (): void => {
      void resolve(controller.signal)
        .then(setFetched)
        // An unreachable session endpoint means "we could not tell", and the
        // honest render for that is the anonymous one — never a stale identity.
        .catch(() => {
          setFetched(null);
        });
    };

    run();

    // Signing in or out changes the identity without unmounting this component —
    // the header lives in the layout, which survives client-side navigation — so
    // it has to be told. See `@/lib/session/session-changed`.
    window.addEventListener(SESSION_CHANGED_EVENT, run);

    return () => {
      controller.abort();
      window.removeEventListener(SESSION_CHANGED_EVENT, run);
    };
  }, [viewer, resolve]);

  const resolvedViewer = fetched ?? null;
  const viewerPending = fetched === undefined;

  // Null when no dashboard origin is configured, in which case the control is
  // not rendered at all — see `@/lib/account`.
  const activeLocale: SiteLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const account = accountUrl(activeLocale);
  const siteLocales: readonly SiteLocale[] = STOREFRONT_LOCALES;

  useEffect(() => {
    if (!languageOpen) return;

    function closeOnOutsideClick(event: PointerEvent): void {
      if (!languageSwitcherRef.current?.contains(event.target as Node)) {
        setLanguageOpen(false);
      }
    }

    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, [languageOpen]);

  function switchLocale(nextLocale: SiteLocale) {
    setLanguageOpen(false);
    router.replace(pathname, { locale: nextLocale });
  }

  function close() {
    setMenuOpen(false);
  }

  const items = asArray(z.string(), tm.raw("items"));

  return (
    <>
      <div className="topbar">
        <div className="marquee">
          <div className="marquee__track">
            {items.map((s) => (
              <span className="marquee__item" key={s}>
                {s}
              </span>
            ))}
          </div>
          <div className="marquee__track" aria-hidden="true">
            {items.map((s) => (
              <span className="marquee__item" key={`dup-${s}`}>
                {s}
              </span>
            ))}
          </div>
        </div>
      </div>
      <header className="header">
        <div className="wrap header__row">
          <Link className="brand" href="/">
            <Image
              src="/logo.png"
              alt="NexumLabs"
              width={1240}
              height={270}
              priority
              className="brand__logo"
            />
          </Link>

          <nav
            className={`nav${menuOpen ? " open" : ""}`}
            aria-label={tc("primaryNav")}
          >
            <Link href="/products" onClick={close}>
              {tc("nav.products")}
            </Link>
            <Link href="/bundles" onClick={close}>
              {tc("nav.bundles")}
            </Link>
            <Link href="/coa" onClick={close}>
              {tc("nav.coa")}
            </Link>
            <Link href="/faq" onClick={close}>
              {tc("nav.faq")}
            </Link>
            <Link href="/blog" onClick={close}>
              {tc("nav.blog")}
            </Link>
            <Link href="/contact" onClick={close}>
              {tc("nav.contact")}
            </Link>
            <div className="nav__util">
              <div
                ref={languageSwitcherRef}
                className="language-switcher"
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setLanguageOpen(false);
                    languageTriggerRef.current?.focus();
                  }
                }}
              >
                <button
                  ref={languageTriggerRef}
                  type="button"
                  className="btn btn--ghost btn--sm language-switcher__trigger"
                  aria-label={`${tc("switchLanguage")}: ${tc(`languages.${activeLocale}`)}`}
                  aria-expanded={languageOpen}
                  aria-controls="language-options"
                  onClick={() => setLanguageOpen((open) => !open)}
                >
                  <LanguageFlag locale={activeLocale} />
                  <span>{tc(`languages.${activeLocale}`)}</span>
                  <svg
                    viewBox="0 0 16 16"
                    aria-hidden="true"
                    className="language-switcher__chevron"
                  >
                    <path d="m3 6 5 5 5-5" />
                  </svg>
                </button>
                <div
                  id="language-options"
                  role="group"
                  className="language-switcher__options"
                  aria-label={tc("switchLanguage")}
                  hidden={!languageOpen}
                >
                  {siteLocales.map((option) => (
                    <button
                      type="button"
                      key={option}
                      className="language-switcher__option"
                      aria-current={option === activeLocale ? "true" : undefined}
                      onClick={() => {
                        switchLocale(option);
                        close();
                      }}
                    >
                      <LanguageFlag locale={option} />
                      <span>{tc(`languages.${option}`)}</span>
                      {option === activeLocale && (
                        <span className="language-switcher__check" aria-hidden="true">
                          ✓
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
              <AccountControl
                viewer={resolvedViewer}
                pending={viewerPending}
                accountHref={account}
                onNavigate={close}
              />
            </div>
          </nav>

          <div className="header__cta">
            <div className="header__search">
              <button
                type="button"
                className="btn btn--ghost btn--sm header__search-toggle"
                aria-label={tc("search.label")}
                aria-expanded={searchOpen}
                onClick={() => setSearchOpen((open) => !open)}
              >
                <IconSearch />
              </button>
              {searchOpen && (
                <form
                  className="header__search-form"
                  role="search"
                  onSubmit={submitSearch}
                >
                  <input
                    type="search"
                    name="q"
                    value={searchValue}
                    onChange={(event) => setSearchValue(event.target.value)}
                    placeholder={tc("search.placeholder")}
                    aria-label={tc("search.label")}
                    maxLength={SEARCH_MAX_LENGTH}
                    autoFocus
                    className="header__search-input"
                  />
                </form>
              )}
            </div>

            {/* STILL A LINK TO A REAL URL, and that is the whole design. The
                drawer is an enhancement: intercepting the click is what opens
                it, so a visitor without JavaScript — and anyone who middle- or
                cmd-clicks to open the basket in a new tab — still gets the
                `/cart` page this href points at. A <button> here would have
                deleted both of those. */}
            <Link
              className="btn btn--primary btn--sm header__cart-btn"
              href="/cart"
              aria-haspopup="dialog"
              aria-expanded={cartOpen}
              aria-label={itemCount > 0 ? `${tc("cart")} (${itemCount})` : tc("cart")}
              onClick={(event: React.MouseEvent<HTMLAnchorElement>) => {
                // A modified or non-primary click keeps its native meaning.
                if (
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey ||
                  event.button !== 0
                ) {
                  return;
                }
                event.preventDefault();
                close();
                setCartOpen(true);
              }}
            >
              <IconCart />
              {/* Hidden from the accessibility tree either way (the Link's own
                  `aria-label` above is the real accessible name) — `header__cart-label`
                  additionally goes visually hidden on mobile so the icon + badge
                  alone fit alongside a full-size logo. See globals.css. */}
              <span className="header__cart-label" aria-hidden="true">
                {tc("cart")}
              </span>
              {itemCount > 0 && (
                <span className="header__cart-badge" aria-hidden="true">
                  {itemCount}
                </span>
              )}
            </Link>
          </div>

          <button
            className="menu-btn btn btn--ghost btn--sm"
            aria-label={tc("menu")}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <IconMenu />
            {/* Same treatment as the cart label above — `aria-label` on the
                button already carries the accessible name, so this is free
                to go visually hidden on mobile without touching a11y. */}
            <span className="menu-btn__label">{tc("menu")}</span>
          </button>
        </div>
      </header>

      {/* Rendered from the header because the header owns the control that
          opens it; it portals itself to <body>, so its position in this tree
          costs it nothing. */}
      <CartDrawer open={cartOpen} onClose={closeCart} />
    </>
  );
}
