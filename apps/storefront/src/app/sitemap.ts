import type { MetadataRoute } from "next";
import type { Locale } from "@nexum/contracts";
import { STOREFRONT_LOCALES } from "@nexum/i18n";
import { fetchAllBlogPosts, fetchAllProducts, fetchCategories, fetchCertificates } from "@/lib/api";
import { moleculePages } from "@/lib/catalog/certificate-pages";
import { dosagePages } from "@/lib/catalog/dosage";
import { blogLocales, variantMedia } from "@/lib/catalog/view";
import { LOCALIZED_PAGES, localizedPageAlternates, type LocalizedPage } from "@/lib/localized-pages";
import { selectHomeCategories } from "@/lib/home";
import { COUNTRY_PRODUCT_LOCALES, SERVED_COUNTRIES, isProductCountry } from "@/lib/shipping/served-countries";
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
 * A localized page (`LOCALIZED_PAGES`) lists each locale's own address instead.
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
  "/trust",
  "/about",
  ...SERVED_COUNTRIES.map((country) => `/buy/${country.slug}`),
];

type Entry = MetadataRoute.Sitemap[number];

/** One entry per locale for a path that is the same in every locale. */
function everyLocale(path: string, priority: number, changeFrequency: Entry["changeFrequency"]): Entry[] {
  return STOREFRONT_LOCALES.map((locale) => ({
    url: absoluteUrl(locale, path),
    changeFrequency,
    priority,
    alternates: { languages: localeAlternates(path) },
  }));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [products, certificates, posts, categories] = await Promise.all([
    safeProducts(),
    safeCertificates(),
    safeBlogPosts(),
    safeCategories(),
  ]);

  // The home page outranks everything; it is also what changes most often.
  const staticEntries = STATIC_PATHS.flatMap((path) =>
    path === "/" ? everyLocale(path, 1, "weekly") : everyLocale(path, 0.5, "monthly"),
  );

  const localizedEntries = (Object.keys(LOCALIZED_PAGES) as LocalizedPage[]).flatMap((page) =>
    STOREFRONT_LOCALES.map((locale) => ({
      url: absoluteUrl(locale, LOCALIZED_PAGES[page][locale]),
      changeFrequency: "monthly" as const,
      priority: 0.6,
      alternates: { languages: localizedPageAlternates(page) },
    })),
  );

  // Products get the higher priority: they are what the store sells and what a
  // search result should land on. Dosage pages exist only for products with
  // more than one dosage (`dosagePages`).
  // The product's photos ride along with its page, so image search can find them.
  const productEntries = products.flatMap((product) => [
    ...everyLocale(`/products/${product.slug}`, 0.8, "weekly").map((entry) => ({
      ...entry,
      lastModified: new Date(product.updatedAt),
      ...(product.media.length === 0 ? {} : { images: product.media.map((asset) => asset.url) }),
    })),
    ...dosagePages(product).flatMap((page) => {
      const image = variantMedia(product, page.variant);
      return everyLocale(`/products/${product.slug}/${page.slug}`, 0.7, "weekly").map((entry) => ({
        ...entry,
        ...(image ? { images: [image.url] } : {}),
      }));
    }),
  ]);

  // Only the categories a shopper can browse: an empty one is a 404.
  const categoryEntries = categories.flatMap((category) =>
    everyLocale(`/categories/${category.slug}`, 0.7, "weekly"),
  );

  // "<product> delivered to <country>", in the country's own languages only
  // (`COUNTRY_PRODUCT_LOCALES`): elsewhere the address redirects to the product.
  const productCountryEntries = products.flatMap((product) =>
    SERVED_COUNTRIES.flatMap((country) => {
      if (!isProductCountry(country.slug)) return [];
      const locales: readonly Locale[] = COUNTRY_PRODUCT_LOCALES[country.slug];
      const path = `/buy/${country.slug}/${product.slug}`;
      return locales.map((locale) => ({
        url: absoluteUrl(locale, path),
        changeFrequency: "weekly" as const,
        priority: 0.6,
        alternates: { languages: localeAlternates(path, locales) },
      }));
    }),
  );

  const analysisEntries = moleculePages(certificates).flatMap((page) => [
    ...everyLocale(`/coa/${page.productSlug}`, 0.6, "weekly"),
    ...page.lots.flatMap((lot) => everyLocale(`/coa/${page.productSlug}/${lot.lotSlug}`, 0.5, "monthly")),
  ]);

  // POSTS ARE LISTED ONLY IN THE LOCALES THEY EXIST IN (decision D8c): a
  // Spanish-only post gets one entry and no English alternate, because the
  // English URL is a 404 and a sitemap advertising it is a crawl error report.
  const blogEntries = posts.flatMap((post) => {
    const path = `/blog/${post.slug}`;
    const locales = blogLocales(post);
    return locales.map((locale) => ({
      url: absoluteUrl(locale, path),
      ...(post.coverUrl ? { images: [post.coverUrl] } : {}),
      changeFrequency: "monthly" as const,
      priority: 0.6,
      alternates: { languages: localeAlternates(path, locales) },
    }));
  });

  return [
    ...staticEntries,
    ...localizedEntries,
    ...categoryEntries,
    ...productEntries,
    ...productCountryEntries,
    ...analysisEntries,
    ...blogEntries,
  ];
}

/** Every product, or none — never a thrown build failure. See the module note. */
async function safeProducts(): Promise<Awaited<ReturnType<typeof fetchAllProducts>>> {
  try {
    return await fetchAllProducts();
  } catch {
    return [];
  }
}

/** Every published certificate, or none — never a thrown build failure. */
async function safeCertificates(): Promise<Awaited<ReturnType<typeof fetchCertificates>>> {
  try {
    return await fetchCertificates();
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

/** Every browsable category, or none — never a thrown build failure. */
async function safeCategories(): Promise<ReturnType<typeof selectHomeCategories>> {
  try {
    return selectHomeCategories(await fetchCategories());
  } catch {
    return [];
  }
}
