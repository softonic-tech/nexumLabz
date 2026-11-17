import type { Locale } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, STOREFRONT_LOCALES, storefrontUrl } from "@nexum/i18n";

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

/**
 * An absolute, locale-correct storefront URL. The default locale (`en`) is unprefixed (`as-needed`).
 *
 * A prefixed locale's home is `/es`, not `/es/`: the server answers the slashed
 * form with a 308, and a canonical or a sitemap entry must name the address
 * that is served, not one that redirects to it.
 */
export function absoluteUrl(locale: Locale, pathname: string): string {
  const url = storefrontUrl(siteOrigin(), locale, pathname);
  return url === `${siteOrigin()}/` ? url : url.replace(/\/$/, "");
}

/**
 * `hreflang` alternates for one path, keyed by locale, plus `x-default`.
 *
 * A multilingual store that does not emit these gets its translated pages treated as
 * duplicate content, and the one Google picks is not necessarily the one the
 * visitor reads.
 *
 * `x-default` names the page a visitor whose language matches none of them
 * should get: the default-locale URL, which is also what `/` serves. It is only
 * emitted when that page exists — a Spanish-only post has no English page to
 * point at.
 *
 * `locales` narrows the set for a page that does not exist in every language —
 * a Spanish-only blog post (decision D8c) must not advertise an English
 * alternate that 404s.
 */
export function localeAlternates(
  pathname: string,
  locales: readonly Locale[] = STOREFRONT_LOCALES,
): Record<string, string> {
  const alternates: Record<string, string> = Object.fromEntries(
    locales.map((locale) => [locale, absoluteUrl(locale, pathname)] as const),
  );
  if (locales.includes(DEFAULT_STOREFRONT_LOCALE)) {
    alternates["x-default"] = absoluteUrl(DEFAULT_STOREFRONT_LOCALE, pathname);
  }
  return alternates;
}

/** The blog's RSS feed in one language (`app/rss/[file]/route.ts`). */
export function blogFeedUrl(locale: Locale): string {
  return `${siteOrigin()}/rss/${locale}.xml`;
}
