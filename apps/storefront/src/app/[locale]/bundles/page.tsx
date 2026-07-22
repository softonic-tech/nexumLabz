import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { fetchProducts } from "@/lib/api";
import { ProductCatalog } from "@/components/product-catalog";

/**
 * Curated bundles.
 *
 * Reads `GET /v1/products?category=bundles` through the typed client.
 *
 * FILTER IN THE QUERY, NOT IN THE RENDER. Fetching the whole catalog and calling
 * `all.filter(p => p.categories.some(...))` downloads and parses every product
 * to display a handful, and silently truncates at whatever page size happens to
 * be in effect. Category filtering is a query the API already answers, so it is
 * a query — one indexed lookup, and the page size bounds bundles rather than the
 * catalog.
 *
 * `revalidate` is a literal because Next only accepts a statically analysable
 * value in a segment config; the typed client separately tags this fetch
 * `products`, so a catalog write invalidates it immediately via the API's signed
 * revalidation call rather than waiting out the window.
 */
export const revalidate = 60;

/**
 * The category a product must be in to appear here.
 *
 * The same string the API seeds (`apps/api/src/seed/seed.ts`) and the same one
 * the old client-side filter matched, so the page's meaning is unchanged — only
 * where the filtering happens. A slug that does not exist is not an error on
 * either side: the API returns an empty page and the empty state below renders,
 * which is the correct behaviour for a store with no bundles rather than a 500.
 */
const BUNDLE_CATEGORY_SLUG = "bundles";

/**
 * One page of results. The response is cursor-paginated; `<ProductCatalog>`
 * carries `nextCursor` and loads the rest on demand, so this number bounds the
 * first paint rather than the range a customer can reach.
 */
const BUNDLES_PAGE_SIZE = 24;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "bundles" });
  return { title: t("title") };
}

export default async function BundlesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "bundles" });

  // The segment is a string until it is checked. `isStorefrontLocale` is the
  // same narrowing the middleware applies, so an unroutable value degrades to
  // the default rather than being asserted into the request schema.
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;

  // No try/catch, deliberately, and this is a change from the Woo version — it
  // swallowed every failure into `bundles = []`, so an unreachable backend
  // rendered "Bundles are being restocked, check back soon". That is a lie told
  // with a 200, and it is indexable. Letting the error propagate lets ISR keep
  // serving the last good render instead of replacing it with a false one.
  // `sort` is omitted so the API's default (`newest`) applies, matching Woo's
  // default ordering on this page.
  const page = await fetchProducts({
    category: BUNDLE_CATEGORY_SLUG,
    limit: BUNDLES_PAGE_SIZE,
    locale: activeLocale,
  });

  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-ink">{t("heading")}</h1>
      <p className="mt-2 max-w-2xl text-muted">{t("intro")}</p>
      <div className="mt-8">
        {page.items.length > 0 ? (
          // Filter pills are suppressed: every product here is in one category
          // by construction, so the control would have exactly one option. The
          // `category` prop is passed on so a "load more" page-two request stays
          // scoped to bundles rather than paging into the whole catalog.
          //
          // `pageSize` travels too, exactly as it does on /products. It is not
          // read while `showFilters` is false — only a re-query uses it — but a
          // page that fetched 24 rows and hands down "ask the API for whatever
          // it likes next time" is a discrepancy waiting for the day someone
          // turns the pills on, and it costs one line to not have it.
          <ProductCatalog
            initialProducts={page.items}
            initialCursor={page.nextCursor}
            initialHasMore={page.hasMore}
            sort="newest"
            category={BUNDLE_CATEGORY_SLUG}
            pageSize={BUNDLES_PAGE_SIZE}
            showFilters={false}
          />
        ) : (
          <p className="rounded-lg border border-line bg-surface p-10 text-center text-muted">
            {t("empty")}
          </p>
        )}
      </div>
    </div>
  );
}
