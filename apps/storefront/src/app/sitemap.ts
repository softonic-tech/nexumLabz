import type { MetadataRoute } from "next";
import { STOREFRONT_LOCALES } from "@nexum/i18n";
import { fetchAllProducts } from "@/lib/api";
import { absoluteUrl, localeAlternates } from "@/lib/site";

/**
 * The sitemap.
 *
 * WORDPRESS USED TO EMIT THIS. Deleting it deleted the only thing telling a
 * crawler that a product page exists — and a headless Next storefront has no
 * crawlable index of its own catalog, because every product link lives behind a
 * client-rendered grid. Without this file the entire catalog is discoverable
 * only by following links from the home page, which is exactly the traffic loss
 * a replatform is supposed to avoid.
 *
 * IT PAGES THE API TO EXHAUSTION. `fetchAllProducts` follows `nextCursor` rather
 * than requesting the 100-row ceiling once: a sitemap that silently stops at
 * product 100 is worse than no sitemap, because it looks complete.
 *
 * IT DEGRADES RATHER THAN FAILS. A build that cannot reach the API still emits
 * the static routes. Throwing here fails the whole build over a transient
 * catalog read, and a sitemap with the marketing pages beats a deploy that did
 * not happen.
 *
 * BOTH LOCALES, WITH `alternates.languages`. Spanish is served unprefixed and
 * English at `/en`; declaring them as alternates of one another is what stops a
 * bilingual store being treated as duplicate content.
 */
export const revalidate = 3600;

/** Static routes, relative to a locale root. `/` is the home page. */
const STATIC_PATHS: readonly string[] = [
  "/",
  "/products",
  "/bundles",
  "/faq",
  "/contact",
  "/affiliate",
  "/terms",
  "/privacy",
  "/shipping-returns",
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const productSlugs = await safeProductSlugs();

  const paths = [...STATIC_PATHS, ...productSlugs.map((slug) => `/products/${slug}`)];

  return paths.flatMap((path) =>
    STOREFRONT_LOCALES.map((locale) => ({
      url: absoluteUrl(locale, path),
      lastModified: new Date(),
      changeFrequency: path.startsWith("/products/") ? ("weekly" as const) : ("monthly" as const),
      // Products get the higher priority: they are what the store sells and what
      // a search result should land on.
      priority: path.startsWith("/products/") ? 0.8 : 0.5,
      alternates: { languages: localeAlternates(path) },
    })),
  );
}

/** Product slugs, or none — never a thrown build failure. See the module note. */
async function safeProductSlugs(): Promise<readonly string[]> {
  try {
    const products = await fetchAllProducts();
    return products.map((product) => product.slug);
  } catch {
    return [];
  }
}
