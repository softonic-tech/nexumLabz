import type { MetadataRoute } from "next";
import { STOREFRONT_LOCALES } from "@nexum/i18n";
import { fetchAllBlogPosts, fetchAllProducts } from "@/lib/api";
import { blogLocales } from "@/lib/catalog/view";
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
 * ALL LOCALES, WITH `alternates.languages`. English is served unprefixed, while
 * the other languages use their prefix (`/es`, `/fr`, …); declaring them as alternates of one
 * another keeps translated pages from being treated as duplicate content.
 */
export const revalidate = 3600;

/** Static routes, relative to a locale root. `/` is the home page. */
const STATIC_PATHS: readonly string[] = [
  "/",
  "/products",
  "/bundles",
  "/coa",
  "/blog",
  "/faq",
  "/contact",
  "/affiliate",
  "/terms",
  "/privacy",
  "/disclaimer",
  "/notice",
  "/returns",
  "/shipping-returns",
  /* Pages de réassurance marque et d’autorité analytique : servies dans les
     quatre langues, un lien par langue dans le sitemap. */
  "/legit",
  "/peptide-lab-analysis",
  "/trust",
  "/about",
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [productSlugs, posts] = await Promise.all([safeProductSlugs(), safeBlogPosts()]);

  const paths = [...STATIC_PATHS, ...productSlugs.map((slug) => `/products/${slug}`)];

  const catalogEntries = paths.flatMap((path) =>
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

  // POSTS ARE LISTED ONLY IN THE LOCALES THEY EXIST IN (decision D8c): a
  // Spanish-only post gets one entry and no English alternate, because the
  // English URL is a 404 and a sitemap advertising it is a crawl error report.
  const blogEntries = posts.flatMap((post) => {
    const path = `/blog/${post.slug}`;
    const locales = blogLocales(post);
    return locales.map((locale) => ({
      url: absoluteUrl(locale, path),
      lastModified: new Date(post.publishedAt),
      changeFrequency: "monthly" as const,
      priority: 0.6,
      alternates: { languages: localeAlternates(path, locales) },
    }));
  });

  return [...catalogEntries, ...blogEntries];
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

/** Every published post (all locales), or none — never a thrown build failure. */
async function safeBlogPosts(): Promise<Awaited<ReturnType<typeof fetchAllBlogPosts>>> {
  try {
    return await fetchAllBlogPosts();
  } catch {
    return [];
  }
}
