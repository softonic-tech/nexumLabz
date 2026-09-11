import type { AdminHttp } from "./http";
import { listProducts } from "./api";

/**
 * The products that may be offered as add-ons, for the picker in the form.
 *
 * ONE PLACE, because both product pages need it and the locale-name fallback
 * would otherwise be copied into each of them — the third and fourth copy of a
 * rule that is already written twice.
 *
 * FILTERED CLIENT-SIDE, deliberately. `adminProductListQuerySchema` is
 * `.strict()` and has no `listed` member, so the admin list cannot be asked for
 * add-ons; the admin list does, however, return them, which the public one does
 * not. Widening the query schema to express this would put a merchandising axis
 * into a query string for no gain — the set is small and one page covers it.
 *
 * NEVER THROWS. The create page has no failure mode today, and a picker is not
 * worth giving it one: an API blip must leave the operator able to write a
 * product, not staring at an error where a form should be.
 */
export interface AddOnCandidateRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
}

export async function loadAddOnCandidates(
  http: AdminHttp,
  locale: "es" | "en",
  excludeProductId?: string,
): Promise<readonly AddOnCandidateRow[]> {
  try {
    const page = await listProducts(http, { limit: 100, sort: "name", locale });

    return page.items
      .filter((product) => !product.listed)
      .filter((product) => product.id !== excludeProductId)
      .map((product) => ({
        id: product.id,
        slug: product.slug,
        // Same fallback chain the product pages already use for a title:
        // the operator's locale, then whatever translation exists, then the
        // slug — which is always present and always unique.
        name:
          product.translations.find((translation) => translation.locale === locale)
            ?.name ??
          product.translations[0]?.name ??
          product.slug,
      }));
  } catch {
    return [];
  }
}
