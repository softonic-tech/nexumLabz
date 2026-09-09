"use client";

import { useState } from "react";
import { z } from "zod";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { useCart } from "@/components/cart-provider";
import { accountUrl } from "@/lib/account";
import { AccountControl, type StoreViewer } from "@/components/account-control";
import { asArray } from "@/lib/messages";

export interface HeaderProps {
  /**
   * The signed-in customer, or null. Resolved by the LAYOUT from the sealed
   * httpOnly cookie and passed down: this component is a client component and
   * cannot read the session itself, which is the point — the cookie is not
   * readable by browser JavaScript.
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

  // Null when no dashboard origin is configured, in which case the control is
  // not rendered at all — see `@/lib/account`.
  const account = accountUrl();
  const other = locale === "es" ? "en" : "es";
  const otherLocaleUpper = other.toUpperCase();

  function switchLocale() {
    router.replace(pathname, { locale: other });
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
            <Link href="/faq" onClick={close}>
              {tc("nav.faq")}
            </Link>
            <Link href="/contact" onClick={close}>
              {tc("nav.contact")}
            </Link>
            <div className="nav__util">
              <button
                className="btn btn--ghost btn--sm"
                aria-label={tc("switchLanguage")}
                onClick={() => {
                  switchLocale();
                  close();
                }}
              >
                {otherLocaleUpper}
              </button>
              <AccountControl viewer={viewer} accountHref={account} onNavigate={close} />
            </div>
          </nav>

          <div className="header__cta">
            <Link className="btn btn--primary btn--sm" href="/cart">
              {itemCount > 0 ? `${tc("cart")} (${itemCount})` : tc("cart")}
            </Link>
          </div>

          <button
            className="menu-btn btn btn--ghost btn--sm"
            aria-label={tc("menu")}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            {tc("menu")}
          </button>
        </div>
      </header>
    </>
  );
}
