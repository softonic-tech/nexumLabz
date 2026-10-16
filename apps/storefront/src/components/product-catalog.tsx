"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { CategoryListItem, ProductSortMode, PublicProduct } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { ALL_CATEGORIES, CategoryPills, ProductGrid } from "@/components/product-grid";
import { catalogKindQuery } from "@/lib/catalog/listing";
import { categoryName } from "@/lib/catalog/view";
import { fetchProducts } from "@/lib/api";

/**
 * The catalog index's paging shell.
 *
 * WHY IT EXISTS. `GET /v1/products` is CURSOR-paginated with a hard `limit`
 * ceiling of 100, and the catalog page used to request that ceiling and throw
 * `hasMore` away. A store with 101 products would have shown 100 of them
 * forever, with no error, no warning and nothing in a test to notice — the
 * hundred-and-first product simply would not exist as far as the catalog was
 * concerned.
 *
 * THE FIRST PAGE IS SERVER-RENDERED. It arrives in the HTML from the server
 * component that renders this one, so the page is indexable and has no loading
 * state on first paint; only the SUBSEQUENT pages are fetched from the browser.
 * That also means a visitor with JavaScript disabled still sees a full first
 * page of products rather than an empty grid.
 *
 * THE CURSOR IS OPAQUE. It is whatever the API handed back, passed straight to
 * the next request. Nothing here reconstructs it, offsets it or sorts by it —
 * a cursor derived on the client is a cursor that breaks the moment the API
 * changes its ordering.
 *
 * THE CATEGORY FILTER IS A QUERY, NOT A CLIENT-SIDE FILTER. `<ProductGrid>` can
 * filter the rows it holds, and that is correct for a page that holds all of
 * them — but this component holds ONE PAGE. Filtering it locally showed a
 * shopper only the members of a category that happened to be inside the first 24
 * rows, under a "load more" button labelled for the whole catalog, with nothing
 * saying the view was partial. So a pill selection resets the cursor and re-asks
 * the API, which is the only party that can see the whole category. The pills
 * themselves come from `GET /v1/categories` — the canonical list — because pills
 * derived from the loaded page would vanish as soon as the page was filtered
 * down to one category, stranding the shopper inside it.
 */
interface ProductCatalogProps {
  /** The first page, rendered on the server. */
  initialProducts: readonly PublicProduct[];
  initialCursor: string | null;
  initialHasMore: boolean;
  /** The sort the first page was fetched with — later pages must match it. */
  sort: ProductSortMode;
  /**
   * A FIXED category scope (the bundles page). Every query stays inside it and
   * no pill can leave it; it is the page's identity, not a filter.
   */
  category?: string;
  /**
   * A FIXED product-kind scope, the same idea as `category` above but for a
   * page whose identity is "every PACK", not a category tag — e.g. the
   * bundles page, which no longer depends on packs being manually tagged
   * `bundles` to appear. There is no pill for this (nothing here needs one:
   * the caller's page has already committed to one kind), so it only needs
   * to survive a "load more" — never wired into `selectCategory`.
   */
  kind?: "SIMPLE" | "PACK";
  /**
   * The categories a shopper may filter by, from `GET /v1/categories`.
   *
   * Supplying them turns the pills into a server query owned by this component.
   * Omitting them leaves filtering to `<ProductGrid>`, which is only honest when
   * the whole set is already loaded.
   */
  categories?: readonly CategoryListItem[];
  /**
   * The category `?category=` asked for, already validated against the canonical
   * list by the server component — which also fetched page one INSIDE it, so
   * this only tells the pills which one is lit.
   *
   * Distinct from `category` above: that one is a scope no pill may leave, this
   * one is a starting selection a shopper can change.
   */
  initialCategory?: string;
  /** The `limit` the server used for page one, so a re-query matches it. */
  pageSize?: number;
  showFilters?: boolean;
  /**
   * The `?q=` the server already validated and used for page one, entered
   * from the header's search box. There is no in-page way to CHANGE it —
   * that always goes through a real navigation, the same way `initialCategory`
   * arrives from the URL rather than from a control this component owns — but
   * a category-pill click or "load more" still has to carry it forward, or
   * switching category while a search is active would silently drop the term.
   */
  initialSearch?: string;
}

export function ProductCatalog({
  initialProducts,
  initialCursor,
  initialHasMore,
  sort,
  category: scope,
  kind,
  categories,
  initialCategory,
  pageSize,
  showFilters = true,
  initialSearch,
}: ProductCatalogProps) {
  const t = useTranslations("products");
  const activeLocale = useLocale();
  const locale = isStorefrontLocale(activeLocale) ? activeLocale : DEFAULT_STOREFRONT_LOCALE;

  const [products, setProducts] = useState<readonly PublicProduct[]>(initialProducts);
  const [cursor, setCursor] = useState<string | null>(initialCursor);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  // Seeded from the fixed scope so the bundles page's "load more" stays inside
  // `bundles` exactly as before, then from the URL's `?category=` — which the
  // server already applied to page one. Without that second fallback the pills
  // rendered "all" over an unfiltered catalog no matter what the link said.
  const [category, setCategory] = useState<string>(scope ?? initialCategory ?? ALL_CATEGORIES);

  // Pills are OURS only when the caller handed us the canonical list; otherwise
  // the grid keeps its own local filter and this component stays a pure pager.
  const ownsFilter = showFilters && categories !== undefined && categories.length > 0;

  /** `all` means "no category in the query", not a category slugged `all`. */
  function categoryQuery(slug: string): { category?: string } {
    return slug === ALL_CATEGORIES ? {} : { category: slug };
  }

  /** Packs stay out of "all" (see `catalogKindQuery`); a fixed kind always wins. */
  function kindQuery(slug: string): { kind?: "SIMPLE" | "PACK" } {
    return catalogKindQuery({
      category: slug === ALL_CATEGORIES ? null : slug,
      search: initialSearch,
      fixedKind: kind,
    });
  }

  /** Carries the active search term into a re-query; absent means no search. */
  function searchQuery(): { search?: string } {
    return initialSearch === undefined ? {} : { search: initialSearch };
  }

  /**
   * Put the selection in the address bar, so the view a shopper is looking at is
   * the view they can send someone.
   *
   * `history.replaceState` RATHER THAN THE ROUTER. A `router.replace` would
   * re-run the server component this page is rendered by, which would re-fetch
   * the very page the click has already fetched here and hand back a second copy
   * of it. The native history API is what Next documents for updating search
   * params without a server round trip.
   *
   * REPLACE, NOT PUSH: a filter is a restatement of the current page, not a new
   * one, and pushing would make Back walk backwards through every pill a shopper
   * tried before leaving the catalog.
   *
   * Only when the pills are OURS — the bundles page's fixed scope is its route's
   * identity, and writing `?category=bundles` onto `/bundles` would be noise.
   */
  function syncCategoryParam(slug: string): void {
    if (!ownsFilter) return;

    const url = new URL(window.location.href);
    if (slug === ALL_CATEGORIES) {
      url.searchParams.delete("category");
    } else {
      url.searchParams.set("category", slug);
    }
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }

  async function loadMore() {
    if (cursor === null || loading) return;
    setLoading(true);
    setFailed(false);
    try {
      const page = await fetchProducts({
        sort,
        locale,
        cursor,
        ...categoryQuery(category),
        ...kindQuery(category),
        ...searchQuery(),
      });
      // Concatenated, never merged by id: the cursor guarantees the API does not
      // re-send a row, and de-duplicating here would hide it if it ever did.
      setProducts((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
      setHasMore(page.hasMore && page.nextCursor !== null);
    } catch {
      // The already-loaded products stay on screen. Replacing a working grid
      // with an error page because page three failed is a worse outcome than a
      // retryable message under it.
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  /**
   * Re-ask the API for page one of a category.
   *
   * NO CURSOR: a cursor is only meaningful inside the query that produced it,
   * and carrying one across a filter change is how a paginated list starts
   * skipping rows. The products are REPLACED rather than appended for the same
   * reason — this is a different query, not the next page of the current one.
   *
   * A failed switch REVERTS the pill. Leaving it selected over the previous
   * category's products would show a shopper a filter that is not the one they
   * are looking at.
   */
  async function selectCategory(slug: string) {
    if (slug === category || loading) return;
    const previous = category;
    setCategory(slug);
    setLoading(true);
    setFailed(false);
    try {
      const page = await fetchProducts({
        sort,
        locale,
        ...(pageSize === undefined ? {} : { limit: pageSize }),
        ...categoryQuery(slug),
        ...kindQuery(slug),
        ...searchQuery(),
      });
      setProducts(page.items);
      setCursor(page.nextCursor);
      setHasMore(page.hasMore && page.nextCursor !== null);
      // AFTER the query settles, never before: a URL naming a category whose
      // products failed to load is a link that promises something the page is
      // not showing, and it is the URL a shopper would copy.
      syncCategoryParam(slug);
    } catch {
      setCategory(previous);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      {ownsFilter && (
        <CategoryPills
          options={categories.map((entry) => ({
            slug: entry.slug,
            name: categoryName(entry, locale),
          }))}
          selected={category}
          disabled={loading}
          onSelect={(slug) => void selectCategory(slug)}
        />
      )}

      {products.length === 0 ? (
        // Rendered INSIDE the shell, not as an early return: a category with no
        // products must not take the pills off the page with it, or the shopper
        // has no way back to the rest of the catalog.
        <p className="mt-6 rounded-lg border border-line bg-surface p-10 text-center text-muted">
          {initialSearch === undefined
            ? t("empty")
            : t("noResultsForQuery", { query: initialSearch })}
        </p>
      ) : (
        <ProductGrid products={products} showFilters={showFilters && !ownsFilter} />
      )}

      {failed && (
        <p role="alert" className="mt-6 text-center text-sm text-red-600">
          {t("loadError")}
        </p>
      )}

      {hasMore && (
        <div className="mt-10 text-center">
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={loading}
            className="rounded border border-line px-8 py-3 text-sm font-medium text-ink transition hover:border-accent disabled:opacity-50"
          >
            {loading ? t("loading") : t("loadMore")}
          </button>
        </div>
      )}
    </div>
  );
}
