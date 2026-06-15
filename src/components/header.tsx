"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { useCart } from "@/components/cart-provider";

export function Header() {
  const tc = useTranslations("common");
  const tm = useTranslations("marquee");
  const { itemCount } = useCart();
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  const accountUrl = `${process.env.NEXT_PUBLIC_WP_URL ?? "https://nexumlabs.eu"}/my-account/`;
  const other = locale === "es" ? "en" : "es";
  const otherLocaleUpper = other.toUpperCase();

  function switchLocale() {
    router.replace(pathname, { locale: other });
  }

  function close() {
    setMenuOpen(false);
  }

  const items = tm.raw("items") as string[];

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
            <span className="brand__mark">
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M5 18L12 6l7 12"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M8.5 18L12 12l3.5 6"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity="0.5"
                />
              </svg>
            </span>
            <span className="brand__name">NexumLabs</span>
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
          </nav>

          <div className="header__cta">
            <button
              className="btn btn--ghost btn--sm"
              aria-label={tc("switchLanguage")}
              onClick={switchLocale}
            >
              {otherLocaleUpper}
            </button>
            <a className="btn btn--ghost btn--sm" href={accountUrl}>
              {tc("account")}
            </a>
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
