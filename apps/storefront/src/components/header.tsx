"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { useCart } from "@/components/cart-provider";
import { CartDrawer } from "@/components/cart-drawer";
import { accountUrl } from "@/lib/account";
import type { StoreViewer } from "@/components/account-control";
import { MenuDrawer } from "@/components/menu-drawer";
import { HeaderLanguageSwitcher } from "@/components/header-language-switcher";
import { asArray } from "@/lib/messages";
import { SESSION_CHANGED_EVENT } from "@/lib/session/session-changed";
import type { CategoryListItem, Locale } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";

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
  /** The menu's category list — the layout already fetches it for the footer. */
  readonly categories?: readonly CategoryListItem[];
}

/**
 * The site header: marquee, then ONE bar.
 *
 * ON A PHONE, three columns — menu on the left, the logo truly centred, search
 * and cart on the right (roadmap NX-09, modelled on optima-labs.eu). The pages,
 * categories, language and account all live in the menu drawer, so the bar
 * never has to squeeze anything out.
 *
 * FROM 1024px (client request, 2026-11-03) the bar is taller and reads left to
 * right: menu and logo, then the three pages the client named — Products,
 * Certificates, Contact — and, on the right, language, search and cart. The
 * drawer keeps everything else (packs, FAQ, blog, categories, account), which
 * is why the menu button stays on desktop too. The bar's nav and language
 * control are hidden below 1024px by CSS, not by JS, so the cached HTML is the
 * same for every screen.
 */
export function Header({ viewer = null, categories = [] }: HeaderProps) {
  const tc = useTranslations("common");
  const tm = useTranslations("marquee");
  const { itemCount } = useCart();
  const locale = useLocale();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchValue, setSearchValue] = useState("");

  // Stable, so the drawer's document-level key listener is registered once
  // rather than torn down and re-added on every header render.
  const closeCart = useCallback(() => {
    setCartOpen(false);
  }, []);
  const closeMenu = useCallback(() => {
    setMenuOpen(false);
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
  const activeLocale: Locale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const account = accountUrl(activeLocale);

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
          <div className="header__start">
            <button
              type="button"
              className="header__icon-btn menu-btn"
              aria-label={tc("menu")}
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}
            >
              <IconMenu />
            </button>
          </div>

          <Link className="brand header__brand" href="/">
            <Image
              src="/logo.png"
              alt="NexumLabs"
              width={1200}
              height={322}
              priority
              className="brand__logo"
            />
          </Link>

          <nav className="header__nav" aria-label={tc("primaryNav")}>
            <Link href="/products">{tc("nav.products")}</Link>
            <Link href="/coa">{tc("nav.coa")}</Link>
            <Link href="/contact">{tc("nav.contact")}</Link>
          </nav>

          <div className="header__end">
            <HeaderLanguageSwitcher />
            <button
              type="button"
              className="header__icon-btn header__search-toggle"
              aria-label={tc("search.label")}
              aria-expanded={searchOpen}
              onClick={() => setSearchOpen((open) => !open)}
            >
              <IconSearch />
            </button>

            {/* STILL A LINK TO A REAL URL, and that is the whole design. The
                drawer is an enhancement: intercepting the click is what opens
                it, so a visitor without JavaScript — and anyone who middle- or
                cmd-clicks to open the basket in a new tab — still gets the
                `/cart` page this href points at. A <button> here would have
                deleted both of those. */}
            <Link
              className="header__icon-btn header__cart-btn"
              href="/cart"
              aria-haspopup="dialog"
              aria-expanded={cartOpen}
              aria-label={itemCount > 0 ? `${tc("cart")} (${itemCount})` : tc("cart")}
              onClick={(event: React.MouseEvent<HTMLAnchorElement>) => {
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
                setCartOpen(true);
              }}
            >
              <IconCart />
              {itemCount > 0 && (
                <span className="header__cart-badge" aria-hidden="true">
                  {itemCount}
                </span>
              )}
            </Link>
          </div>

          {searchOpen && (
            <form className="header__search-form" role="search" onSubmit={submitSearch}>
              <IconSearch />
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
      </header>

      {/* Both portal themselves to <body>; rendered here because the header
          owns the controls that open them. */}
      <MenuDrawer
        open={menuOpen}
        onClose={closeMenu}
        categories={categories}
        viewer={resolvedViewer}
        viewerPending={viewerPending}
        accountHref={account}
      />
      <CartDrawer open={cartOpen} onClose={closeCart} />
    </>
  );
}
