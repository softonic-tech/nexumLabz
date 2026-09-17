import {
  REVALIDATE_TAG_CATEGORIES,
  REVALIDATE_TAG_PRODUCTS,
  categoryListQuerySchema,
  categoryListResponseSchema,
  localeSchema,
  paginatedSchema,
  productListQuerySchema,
  publicPackComponentSchema,
  publicProductSchema,
  slugSchema,
  type CategoryListItem,
  type Locale,
  type Paginated,
  type PublicPackComponent,
  type PublicProduct,
} from "@nexum/contracts";
import type { z } from "zod";

import { ApiError, apiRequest } from "./http";

/**
 * The public catalog: products and categories.
 *
 * Every shape here comes from `@nexum/contracts`. Nothing in this file declares
 * what a product is: a client-local `Product` would be a second definition of a
 * noun the contracts package already owns, and keeping two definitions of the
 * same noun in one app is precisely how a display component ends up reading a
 * field the server stopped sending.
 *
 * Note the response schema: `publicProductSchema`, not `productSchema`. The
 * public projection omits `onHand`, `reserved` and `lowStockThreshold` — a
 * competitor's free daily read of our sell-through rate. Parsing against the
 * narrow schema means that if the API ever regressed to serving the wide shape,
 * this client would reject it rather than quietly ship the numbers into a
 * browser bundle.
 */

/**
 * How long a catalog page may serve stale data.
 *
 * Sixty seconds is the ceiling, not the mechanism: the API enqueues a
 * `storefront.revalidate` row on every catalog mutation and calls
 * `/api/revalidate` with the `products` tag, so a real price or stock change
 * lands immediately. This value only bounds how long a MISSED revalidation can
 * go unnoticed.
 */
export const CATALOG_REVALIDATE_SECONDS = 60;

/**
 * The catalog list query, exactly as `GET /v1/products` parses it.
 *
 * Derived from the contract rather than hand-written, and `.strict()` is
 * preserved deliberately: the API's public query schema has no `status` and no
 * `includeDeleted` member, so a caller that tried to reach a draft product would
 * be rejected HERE, before spending a request to be rejected there.
 */
export const productListRequestSchema = productListQuerySchema
  .extend({ locale: localeSchema.default("es") })
  .strict();

/**
 * What a caller may pass. Every key is optional because every key has either a
 * default or no meaning when absent; the parsed result below is complete.
 */
export type ProductListOptions = Partial<z.output<typeof productListRequestSchema>>;

export interface CatalogFetchOptions {
  readonly signal?: AbortSignal;
}

/**
 * List products.
 *
 * The result is CURSOR-paginated (`hasMore` / `nextCursor`), not an array. That
 * is a genuine behaviour change from the flat Woo list and it is not smoothed
 * over here: a caller that wants a second page must ask for one, and a caller
 * that silently renders only the first page should be visibly doing so.
 */
export async function fetchProducts(
  options: ProductListOptions = {},
  fetchOptions: CatalogFetchOptions = {},
): Promise<Paginated<PublicProduct>> {
  const query = productListRequestSchema.parse(options);

  const { data } = await apiRequest({
    path: "/products",
    schema: paginatedSchema(publicProductSchema),
    query: {
      ...(query.category === undefined ? {} : { category: query.category }),
      ...(query.kind === undefined ? {} : { kind: query.kind }),
      ...(query.search === undefined ? {} : { search: query.search }),
      ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
      sort: query.sort,
      limit: query.limit,
      locale: query.locale,
    },
    revalidate: CATALOG_REVALIDATE_SECONDS,
    tags: [REVALIDATE_TAG_PRODUCTS],
    ...(fetchOptions.signal === undefined ? {} : { signal: fetchOptions.signal }),
  });

  return data;
}

/**
 * The API's hard `limit` ceiling (`productListQuerySchema.limit.max(100)`).
 * Asking for more is a 400, so a full-catalog read must page rather than inflate.
 */
export const CATALOG_MAX_PAGE_SIZE = 100;

/**
 * A safety stop on the cursor loop below: 100 pages × 100 rows = 10 000
 * products. Not a business limit — a guard against a server bug that returns
 * `hasMore: true` forever turning a build into an infinite request loop.
 */
const MAX_CATALOG_PAGES = 100;

/**
 * EVERY product, by following `nextCursor` to exhaustion.
 *
 * WHY THIS IS SEPARATE FROM `fetchProducts`. Cursor pagination is a real
 * property of the API and `fetchProducts` deliberately does not hide it: a page
 * that renders one screen of products should be visibly rendering one screen.
 * But `generateStaticParams` and `sitemap.ts` genuinely need the whole set, and
 * before this existed both called `fetchProducts({ limit: 100 })` and silently
 * truncated — a catalog of 101 products would have had one page pre-rendered
 * short and one URL missing from the sitemap, with nothing failing anywhere.
 *
 * SEQUENTIAL, not parallel, because a cursor is only knowable from the previous
 * response. This runs at BUILD time, not per request.
 */
export async function fetchAllProducts(
  options: Omit<ProductListOptions, "cursor" | "limit"> = {},
  fetchOptions: CatalogFetchOptions = {},
): Promise<readonly PublicProduct[]> {
  const collected: PublicProduct[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < MAX_CATALOG_PAGES; page += 1) {
    const result = await fetchProducts(
      {
        ...options,
        limit: CATALOG_MAX_PAGE_SIZE,
        ...(cursor === undefined ? {} : { cursor }),
      },
      fetchOptions,
    );

    collected.push(...result.items);

    // BOTH conditions, not just `hasMore`: a server that reports more pages but
    // hands back a null cursor would otherwise re-request page one forever.
    if (!result.hasMore || result.nextCursor === null) break;
    cursor = result.nextCursor;
  }

  return collected;
}

/**
 * Fetch one product by slug, or null when there is no such product.
 *
 * NULL RATHER THAN THROW, for the one status that means "this does not exist":
 * the detail page's job on a 404 is to render `notFound()`, and forcing every
 * caller to try/catch an `ApiError` to do that turns a routine outcome into
 * exception control flow. Any OTHER failure still throws — a 500 must not be
 * indistinguishable from a missing product, or an outage renders as a tidy
 * "product not found" page across the whole catalog.
 *
 * The API resolves historic slugs too, so a renamed product keeps answering at
 * every URL it has ever had.
 */
/**
 * The add-ons ONE product's page offers, in the operator's order.
 *
 * A dedicated route rather than a filter over the catalogue: `GET /v1/products`
 * pins `listed: true` server-side, so an unlisted product can never appear in
 * it — which is exactly why the previous post-filtering approach returned
 * nothing at all.
 *
 * Not wrapped in a try/catch here. `fetchAddOns` in `lib/catalog/add-ons.ts` is
 * the layer that decides an upsell must never take the buy button down with it,
 * and putting the decision in two places would hide which one made it.
 */
export async function fetchProductAddOns(
  slug: string,
  options: CatalogFetchOptions = {},
): Promise<readonly PublicProduct[]> {
  const { data } = await apiRequest({
    path: `/products/${encodeURIComponent(slug)}/add-ons`,
    schema: paginatedSchema(publicProductSchema),
    revalidate: CATALOG_REVALIDATE_SECONDS,
    tags: [REVALIDATE_TAG_PRODUCTS],
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });

  return data.items;
}

/**
 * The products ONE pack is made of, resolved from its thin `packComponents`
 * refs and already IN THE ADMIN'S CHOSEN ORDER — the API sorts by `sortOrder`
 * server-side, so this never needs to re-sort what it gets back.
 *
 * Exactly mirrors `fetchProductAddOns` above, for the identical reason:
 * `publicProductSchema.packComponents` cannot embed the components' own full
 * shape without becoming recursive, so a PACK product's page makes one extra
 * call — and only a PACK product's page ever does, since every other product
 * carries an empty `packComponents` array and this is never invoked for it.
 */
export async function fetchProductPackComponents(
  slug: string,
  options: CatalogFetchOptions = {},
): Promise<readonly PublicPackComponent[]> {
  const { data } = await apiRequest({
    path: `/products/${encodeURIComponent(slug)}/pack-components`,
    schema: paginatedSchema(publicPackComponentSchema),
    revalidate: CATALOG_REVALIDATE_SECONDS,
    tags: [REVALIDATE_TAG_PRODUCTS],
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });

  return data.items;
}

export async function fetchProductBySlug(
  slug: string,
  options: { readonly locale?: Locale } & CatalogFetchOptions = {},
): Promise<PublicProduct | null> {
  // A slug that cannot exist need not be asked about. `slugSchema` is the same
  // validator the API's route param uses, so this rejects exactly what it would.
  if (!slugSchema.safeParse(slug).success) return null;

  try {
    const { data } = await apiRequest({
      path: `/products/${encodeURIComponent(slug)}`,
      schema: publicProductSchema,
      revalidate: CATALOG_REVALIDATE_SECONDS,
      tags: [REVALIDATE_TAG_PRODUCTS],
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    return data;
  } catch (error: unknown) {
    if (error instanceof ApiError && error.isNotFound) return null;
    throw error;
  }
}

/**
 * List the categories a shopper may browse.
 *
 * Not paginated by the API and not paginated here — a store's category tree is
 * tens of rows and is rendered whole in a nav. `locale` does not filter; every
 * category carries every locale's name, so a language switch needs no refetch.
 *
 * Tagged `categories` rather than `products`: assigning a product to a category
 * changes this list without changing any product page, and the API signals the
 * two independently.
 */
export async function fetchCategories(
  options: Partial<z.output<typeof categoryListQuerySchema>> & CatalogFetchOptions = {},
): Promise<readonly CategoryListItem[]> {
  const query = categoryListQuerySchema.parse(
    options.locale === undefined ? {} : { locale: options.locale },
  );

  const { data } = await apiRequest({
    path: "/categories",
    schema: categoryListResponseSchema,
    query: { locale: query.locale },
    revalidate: CATALOG_REVALIDATE_SECONDS,
    tags: [REVALIDATE_TAG_CATEGORIES],
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });

  return data.items;
}
