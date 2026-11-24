import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { MIN_SEARCH_TERM_LENGTH, slugSchema, type Locale, type PublicProduct } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { fetchAllProducts, fetchCategories, fetchProducts } from "@/lib/api";
import { ProductCatalog } from "@/components/product-catalog";
import { Link } from "@/i18n/navigation";
import { catalogKindQuery } from "@/lib/catalog/listing";
import { languageTag, pickTranslation } from "@/lib/catalog/view";
import { selectHomeCategories } from "@/lib/home";
import { pageMetadata } from "@/lib/page-metadata";

/**
 * The catalog index.
 *
 * Reads `GET /v1/products` through the typed client. `revalidate = 60` is a
 * literal because Next only accepts a statically analysable value here.
 *
 * The default sort is `manual` — `Product.sortOrder`, the admin's own
 * catalogue-wide ordering (`docs/superpowers/specs/2026-09-15-storefront-admin-expansion.md`
 * §8). This is safe to default to BECAUSE the API's `manual` sort tiebreaks
 * on the same locale-dependent name ordering `name` sort uses whenever two
 * rows share a `sortOrder` — and every row does, until an admin visits the
 * new reorder screen — so a catalogue nobody has reordered yet renders
 * IDENTICALLY to the old `name` default. The active locale stays part of the
 * request, not merely of the render, for exactly that tiebreak.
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

/**
 * The search term the URL asked for, or `undefined`.
 *
 * Bounded to the same 120-character limit the API's own `search` field
 * enforces (`productListQuerySchema`), so an over-long query is dropped here
 * rather than spent as a round trip the API would reject anyway. A repeated
 * `?q=a&q=b` degrades to no search, the same way a repeated `?category=`
 * degrades to no filter above.
 */
function requestedSearch(
  searchParams: Record<string, string | string[] | undefined>,
): string | undefined {
  const raw = searchParams["q"];
  if (typeof raw !== "string") return undefined;

  const trimmed = raw.trim();
  // Below MIN_SEARCH_TERM_LENGTH the API ignores the term anyway; dropping it
  // here too keeps the results heading from claiming a search that never ran.
  return trimmed.length < MIN_SEARCH_TERM_LENGTH || trimmed.length > 120 ? undefined : trimmed;
}

export async function generateMetadata({ params, searchParams }: ProductsPageProps): Promise<Metadata> {
  const { locale } = await params;
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: "products" });
  const metadata = pageMetadata({ locale, path: "/products", title: t("title"), description: t("intro") });
  if (requestedSearch(query)) {
    return { ...metadata, alternates: null, robots: { index: false, follow: true } };
  }

  const slug = requestedCategory(query);
  if (!slug) return metadata;
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const categories = await fetchCategories({ locale: activeLocale });
  if (!selectHomeCategories(categories).some((category) => category.slug === slug)) return metadata;

  return pageMetadata({ locale, path: `/categories/${slug}`, title: t("title"), description: t("intro") });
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
  const resolvedSearchParams = await searchParams;
  const requested = requestedCategory(resolvedSearchParams);
  const search = requestedSearch(resolvedSearchParams);
  const baseQuery = {
    sort: "manual",
    limit: CATALOG_PAGE_SIZE,
    locale: activeLocale,
    ...(search === undefined ? {} : { search }),
  } as const;

  // Packs stay out of the unfiltered "all" view — the same rule the grid's
  // own re-queries apply (`catalogKindQuery`).
  const unfilteredQuery = { ...baseQuery, ...catalogKindQuery({ category: null, search }) };
  const [requestedPage, categories] = await Promise.all([
    fetchProducts(requested === null ? unfilteredQuery : { ...baseQuery, category: requested }),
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
  const page = requested !== null && selected === null ? await fetchProducts(unfilteredQuery) : requestedPage;
  // The A–Z index belongs to the unfiltered catalog only; a failed read hides it.
  const indexProducts =
    selected === null && search === undefined
      ? await fetchAllProducts({ locale: activeLocale }).catch(() => [])
      : [];

  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-ink">
        {search === undefined ? t("heading") : t("resultsForQuery", { query: search })}
      </h1>
      <p className="mt-2 max-w-2xl text-muted">{t("intro")}</p>
      <div className="mt-8">
        {/* Keyed on the query: the header search is a soft navigation to this
            same route, and ProductCatalog seeds its state from these props once.
            Without a new key the server-filtered page arrived and the grid kept
            showing the previous (full) catalog. */}
        <ProductCatalog
          key={`${search ?? ""}|${selected ?? ""}`}
          initialProducts={page.items}
          initialCursor={page.nextCursor}
          initialHasMore={page.hasMore}
          sort="manual"
          categories={categories}
          pageSize={CATALOG_PAGE_SIZE}
          {...(selected === null ? {} : { initialCategory: selected })}
          {...(search === undefined ? {} : { initialSearch: search })}
        />
      </div>
      <ProductIndex products={indexProducts} locale={activeLocale} heading={t("azHeading")} />
    </div>
  );
}

/**
 * Every product, A–Z, as plain links. The grid above pages in more products
 * on the client, so past its first page a crawler reaching the catalog sees
 * no link to the rest; this list is that link.
 */
function ProductIndex({
  products,
  locale,
  heading,
}: {
  readonly products: readonly PublicProduct[];
  readonly locale: Locale;
  readonly heading: string;
}) {
  if (products.length === 0) return null;

  const collator = new Intl.Collator(languageTag(locale), { sensitivity: "base" });
  const entries = products
    .map((product) => ({ slug: product.slug, name: pickTranslation(product, locale)?.name ?? product.slug }))
    .sort((a, b) => collator.compare(a.name, b.name));
  const groups = new Map<string, typeof entries>();
  for (const entry of entries) {
    const letter = entry.name.charAt(0).toLocaleUpperCase(languageTag(locale));
    groups.set(letter, [...(groups.get(letter) ?? []), entry]);
  }

  return (
    <section className="mt-16 border-t border-line pt-10" aria-labelledby="product-index">
      <h2 id="product-index" className="text-sm font-medium uppercase tracking-widest text-muted2">
        {heading}
      </h2>
      <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {[...groups].map(([letter, items]) => (
          <div key={letter}>
            <h3 className="text-sm font-semibold text-ink">{letter}</h3>
            <ul className="mt-2 space-y-1 text-sm">
              {items.map((item) => (
                <li key={item.slug}>
                  <Link href={`/products/${item.slug}`} className="text-muted hover:text-accent">
                    {item.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
