import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { fetchProducts } from "@/lib/api";
import { ProductCatalog } from "@/components/product-catalog";
import { pageMetadata } from "@/lib/page-metadata";

/**
 * Curated bundles — every real PACK product, full stop.
 *
 * Reads `GET /v1/products?kind=PACK` through the typed client.
 *
 * KIND, NOT A CATEGORY TAG. This page used to filter on the `bundles`
 * category, which meant a pack only appeared here if an operator remembered
 * to tag it — an admin-data step fully decoupled from what actually makes a
 * product a pack. `kind` is structural: a product cannot be a pack without
 * it, so this page can no longer silently miss one.
 *
 * FILTER IN THE QUERY, NOT IN THE RENDER. Fetching the whole catalog and
 * calling `all.filter(p => p.kind === "PACK")` downloads and parses every
 * product to display a handful, and silently truncates at whatever page size
 * happens to be in effect. `kind` filtering is a query the API already
 * answers, so it is a query — one indexed lookup, and the page size bounds
 * bundles rather than the catalog.
 *
 * `revalidate` is a literal because Next only accepts a statically analysable
 * value in a segment config; the typed client separately tags this fetch
 * `products`, so a catalog write invalidates it immediately via the API's signed
 * revalidation call rather than waiting out the window.
 */
export const revalidate = 60;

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
  return pageMetadata({ locale, path: "/bundles", title: t("title"), description: t("intro") });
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
    kind: "PACK",
    limit: BUNDLES_PAGE_SIZE,
    locale: activeLocale,
  });

  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-ink">{t("heading")}</h1>
      <p className="mt-2 max-w-2xl text-muted">{t("intro")}</p>
      <div className="mt-8">
        {page.items.length > 0 ? (
          // Filter pills are suppressed: every product here is a PACK by
          // construction, so the control would have exactly one option. The
          // `kind` prop is passed on so a "load more" page-two request stays
          // scoped to packs rather than paging into the whole catalog.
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
            kind="PACK"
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
