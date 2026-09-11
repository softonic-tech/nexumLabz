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
  /**
   * DRAFT add-ons are offered but flagged, and that is the point.
   *
   * The storefront serves only ACTIVE products, so attaching a draft produces a
   * page that silently shows no strip — which is exactly how this was
   * discovered. Hiding drafts from the picker would be worse: attaching an
   * add-on before publishing it is a legitimate order of work. So it is
   * offered, and labelled.
   */
  readonly status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  /**
   * The first active variant's price, for the preview's add-on card.
   *
   * The shop's card shows a price, so a preview without one would not be the
   * "exactly like the storefront" it claims to be. Null when the product has no
   * active variant — in which case the shop would not offer it either.
   */
  readonly priceGross: number | null;
  readonly currency: string | null;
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
      .map((product) => {
        const sellable = product.variants.find((variant) => variant.isActive);
        return {
        id: product.id,
        slug: product.slug,
        status: product.status,
        priceGross: sellable?.price.gross ?? null,
        currency: sellable?.price.currency ?? null,
        // Same fallback chain the product pages already use for a title:
        // the operator's locale, then whatever translation exists, then the
        // slug — which is always present and always unique.
        name:
          product.translations.find((translation) => translation.locale === locale)
            ?.name ??
          product.translations[0]?.name ??
          product.slug,
        };
      });
  } catch {
    return [];
  }
}
