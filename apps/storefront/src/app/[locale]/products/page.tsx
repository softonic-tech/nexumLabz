import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { slugSchema } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { fetchCategories, fetchProducts } from "@/lib/api";
import { ProductCatalog } from "@/components/product-catalog";
import { localeAlternates } from "@/lib/site";

/**
 * The catalog index.
 *
 * Reads `GET /v1/products` through the typed client. `revalidate = 60` is a
 * literal because Next only accepts a statically analysable value here, and the
 * sort is `name` — Woo's `orderby=title`. Name ordering is LOCALE-DEPENDENT on
 * the API, so the active locale is part of the request and not merely part of
 * the render.
 *
 * ONLY THE FIRST PAGE IS FETCHED HERE. The response is cursor-paginated and its
 * `nextCursor` / `hasMore` are handed to `<ProductCatalog>`, which loads further
 * pages on demand. The previous version asked for the API's 100-row ceiling and
 * discarded `hasMore`, so product 101 was unreachable from the catalog with
 * nothing anywhere reporting it.
 *
 * `?category=` IS READ HERE, ON THE SERVER, and not in the browser. Reading it
 * makes this route dynamically rendered — the two cached, tagged fetches below
 * are what keeps that cheap — and that cost buys the three things a client-side
 * read cannot: the filtered view is in the HTML (so it is indexable and shows no
 * flash of the unfiltered catalog), it works with JavaScript off, and a pasted
 * link renders what it says. The home page has linked here with `?category=` all
 * along; nothing read it, so every chip landed on the full catalog with the
 * "all" pill lit — a URL that claimed a filter the page was not applying.
 */
export const revalidate = 60;

/**
 * One page of results.
 *
 * The API's own default, not its maximum. A "load more" that only appears past
 * 100 products is a control nobody exercises until the catalog quadruples —
 * which is precisely when a bug in it would first be discovered, in production.
 */
const CATALOG_PAGE_SIZE = 24;

interface ProductsPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * The category slug the URL asked for, or null.
 *
 * VALIDATED AT THE BOUNDARY with the SAME schema the API's own route param uses
 * (`slugSchema`), so a value this page would forward is exactly one the API
 * would accept — a junk slug is dropped here rather than spent as a round trip
 * to be rejected there.
 *
 * A repeated `?category=a&category=b` arrives as an ARRAY. Two categories is not
 * a query this page can answer, and quietly taking the first element answers a
 * different question than the URL asked; it degrades to no filter instead.
 */
function requestedCategory(
  searchParams: Record<string, string | string[] | undefined>,
): string | null {
  const raw = searchParams["category"];
  if (typeof raw !== "string") return null;

  const parsed = slugSchema.safeParse(raw.trim());
  return parsed.success ? parsed.data : null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "products" });
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const alternates = localeAlternates("/products");
  return {
    title: t("title"),
    description: t("intro"),
    alternates: {
      ...(alternates[activeLocale] === undefined
        ? {}
        : { canonical: alternates[activeLocale] }),
      languages: alternates,
    },
  };
}

export default async function ProductsPage({ params, searchParams }: ProductsPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "products" });

  // The segment is a string until it is checked. `isStorefrontLocale` is the
  // same narrowing the middleware applies, so an unroutable value degrades to
  // the default rather than being asserted into the request schema.
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;

  // THE CANONICAL CATEGORY LIST, fetched alongside page one. The filter pills
  // used to be derived from the products currently loaded, which on a catalog
  // larger than one page meant a pill could only ever reveal the members of its
  // category that happened to fall inside the first `CATALOG_PAGE_SIZE` rows.
  // Sourcing them here — and letting `<ProductCatalog>` turn a selection into a
  // query — is what makes the filtered view complete.
  //
  // In parallel: the two reads are independent, and a category tree is tens of
  // rows against a cached endpoint, so serialising them would add a round trip
  // to first paint for nothing.
  const requested = requestedCategory(await searchParams);
  const baseQuery = {
    sort: "name",
    limit: CATALOG_PAGE_SIZE,
    locale: activeLocale,
  } as const;

  const [requestedPage, categories] = await Promise.all([
    fetchProducts(requested === null ? baseQuery : { ...baseQuery, category: requested }),
    fetchCategories({ locale: activeLocale }),
  ]);

  // A well-formed slug that is not in the CANONICAL list is a stale bookmark or
  // a hand-edited URL. The API answers it with an empty page, and rendering that
  // under an "all" pill would tell a shopper the store is empty. It degrades to
  // the unfiltered catalog instead — one extra request, on the rare path only,
  // rather than a serialised categories-then-products waterfall on every load.
  const selected =
    requested !== null && categories.some((entry) => entry.slug === requested)
      ? requested
      : null;
  const page = requested !== null && selected === null ? await fetchProducts(baseQuery) : requestedPage;

  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-ink">{t("heading")}</h1>
      <p className="mt-2 max-w-2xl text-muted">{t("intro")}</p>
      <div className="mt-8">
        <ProductCatalog
          initialProducts={page.items}
          initialCursor={page.nextCursor}
          initialHasMore={page.hasMore}
          sort="name"
          categories={categories}
          pageSize={CATALOG_PAGE_SIZE}
          {...(selected === null ? {} : { initialCategory: selected })}
        />
      </div>
    </div>
  );
}
