import type { CategoryListItem, PublicProduct } from "@nexum/contracts";

/**
 * The home page's selection rules, kept out of the page module (a Next page
 * file may only export its own conventions) so they can be tested directly.
 */

/** "8 productos" — the client's sketch for the featured row. */
export const FEATURED_PRODUCTS_COUNT = 8;

const BUNDLES_CATEGORY_SLUG = "bundles";

/**
 * The featured row: the admin's own order (Products → Reorder), single
 * products only — the API is already asked for exactly that; filtering again
 * here means a bundle can never slip in even if the query changes.
 */
export function selectFeaturedProducts(catalog: readonly PublicProduct[]): PublicProduct[] {
  return catalog.filter((product) => product.kind !== "PACK").slice(0, FEATURED_PRODUCTS_COUNT);
}

/** Categories worth a tile: not the internal bundles category, not empty, in the API's (admin) order. */
export function selectHomeCategories(categories: readonly CategoryListItem[]): CategoryListItem[] {
  return categories.filter(
    (category) => category.slug !== BUNDLES_CATEGORY_SLUG && category.productCount > 0,
  );
}
