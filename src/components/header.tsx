"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { useCart } from "@/components/cart-provider";

function LocaleSwitcher() {
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const tc = useTranslations("common");
  const other = locale === "es" ? "en" : "es";
  return (
    <button
      onClick={() => router.replace(pathname, { locale: other })}
      className="text-zinc-300 hover:text-white"
      aria-label={tc("switchLanguage")}
    >
      {other.toUpperCase()}
    </button>
  );
}

export function Header() {
  const tc = useTranslations("common");
  const { itemCount } = useCart();
  const accountUrl = `${process.env.NEXT_PUBLIC_WP_URL ?? "https://nexumlabs.eu"}/my-account/`;
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-base/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
        <Link href="/" className="font-mono text-lg tracking-widest text-white">
          NEXUM<span className="text-accent">LABS</span>
        </Link>

        {/* Hamburger — visible only on mobile */}
        <button
          className="sm:hidden text-zinc-300 hover:text-white p-1"
          aria-label={tc("menu")}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
        >
          {menuOpen ? (
            <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          ) : (
            <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          )}
        </button>

        <nav
          className={`${menuOpen ? "flex" : "hidden"} flex-col gap-4 absolute left-0 right-0 top-full bg-base border-b border-line px-6 py-4 text-sm text-zinc-300 sm:static sm:flex sm:flex-row sm:gap-6 sm:border-0 sm:bg-transparent sm:p-0`}
          aria-label={tc("primaryNav")}
        >
          <Link className="hover:text-white" href="/products" onClick={() => setMenuOpen(false)}>
            {tc("nav.products")}
          </Link>
          <Link className="hover:text-white" href="/bundles" onClick={() => setMenuOpen(false)}>
            {tc("nav.bundles")}
          </Link>
          <Link className="hover:text-white" href="/faq" onClick={() => setMenuOpen(false)}>
            {tc("nav.faq")}
          </Link>
          <Link className="hover:text-white" href="/contact" onClick={() => setMenuOpen(false)}>
            {tc("nav.contact")}
          </Link>
        </nav>

        <div className="flex items-center gap-4 text-sm">
          <LocaleSwitcher />
          <a href={accountUrl} className="text-zinc-300 hover:text-white">
            {tc("account")}
          </a>
          <Link
            href="/cart"
            className="rounded border border-line px-3 py-1.5 text-white transition hover:border-accent"
          >
            {itemCount > 0 ? `${tc("cart")} (${itemCount})` : tc("cart")}
          </Link>
        </div>
      </div>
    </header>
  );
}
