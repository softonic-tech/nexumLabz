"use client";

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
  return (
    <header className="sticky top-0 z-50 border-b border-line bg-base/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
        <Link href="/" className="font-mono text-lg tracking-widest text-white">
          NEXUM<span className="text-accent">LABS</span>
        </Link>
        <nav
          className="hidden gap-6 text-sm text-zinc-300 sm:flex"
          aria-label={tc("primaryNav")}
        >
          <Link className="hover:text-white" href="/products">
            {tc("nav.products")}
          </Link>
          <Link className="hover:text-white" href="/bundles">
            {tc("nav.bundles")}
          </Link>
          <Link className="hover:text-white" href="/faq">
            {tc("nav.faq")}
          </Link>
          <Link className="hover:text-white" href="/contact">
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
