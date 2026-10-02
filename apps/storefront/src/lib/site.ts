import type { Locale } from "@nexum/contracts";
import { STOREFRONT_LOCALES, storefrontUrl } from "@nexum/i18n";

/**
 * Where this storefront lives, from the outside.
 *
 * NEEDED BECAUSE WORDPRESS IS GONE. WordPress emitted the sitemap, the canonical
 * tags and the Open Graph URLs; nothing did after the cutover, and every one of
 * those needs an ABSOLUTE origin that a relative Next route cannot supply.
 *
 * `NEXT_PUBLIC_` because `sitemap.ts` runs at build time and the JSON-LD block is
 * rendered into HTML — both server-side today, but a client component that ever
 * needs a canonical URL would find the variable stripped from its bundle
 * otherwise, and a silently empty origin produces a sitemap of relative URLs
 * that Google discards without comment.
 *
 * The dev fallback is the port `nx run storefront:dev` actually serves on. It is
 * a fallback and not a default: a production deployment that forgets this
 * variable publishes localhost URLs to a crawler, which is why the value is
 * documented in `.env.example` rather than left to be inferred.
 */
export function siteOrigin(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3100").replace(/\/+$/, "");
}

/** An absolute, locale-correct storefront URL. `es` is unprefixed (`as-needed`). */
export function absoluteUrl(locale: Locale, pathname: string): string {
  return storefrontUrl(siteOrigin(), locale, pathname);
}

/**
 * `hreflang` alternates for one path, keyed by locale, plus `x-default`.
 *
 * A multilingual store that does not emit these gets its translated pages treated as
 * duplicate content, and the one Google picks is not necessarily the one the
 * visitor reads.
 *
 * `locales` narrows the set for a page that does not exist in every language —
 * a Spanish-only blog post (decision D8c) must not advertise an English
 * alternate that 404s.
 */
export function localeAlternates(
  pathname: string,
  locales: readonly Locale[] = STOREFRONT_LOCALES,
): Record<string, string> {
  const entries = locales.map((locale) => [locale, absoluteUrl(locale, pathname)] as const);
  return Object.fromEntries(entries);
}
