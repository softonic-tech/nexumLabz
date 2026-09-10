import type { Locale, PublicProduct } from "@nexum/contracts";
import { fetchAllProducts } from "@/lib/api";
import { isPurchasable } from "./view";

/**
 * The ADD-ONS a product page may offer.
 *
 * An add-on is a product with `listed: false`: it is deliberately absent from
 * the catalog index, but it is a perfectly normal ACTIVE product with a slug, a
 * detail page and variants a shopper can buy. Bacteriostatic water, syringes,
 * an extra scoop — things nobody browses for and everybody needs at checkout.
 *
 * WHY THE FILTER IS HERE AND NOT IN THE QUERY. `GET /v1/products` has no
 * `listed` parameter yet: `productListQuerySchema` is `.strict()` and carries
 * `category`, `search`, `sort`, `cursor` and `limit` only, so asking the API for
 * add-ons is not currently expressible. The moment the public list learns to
 * filter on the column — which is also what stops add-ons appearing on
 * `/products` — this function should pass it and stop post-filtering, and it
 * MUST be changed in the same commit: a public list that hides unlisted rows
 * would leave this reading a page that can no longer contain one, and the strip
 * would silently empty rather than fail.
 */

/**
 * How many add-ons the strip offers.
 *
 * A strip, not a second catalog. Four is what fits on one row beside a product
 * without competing with the thing the page is actually selling; past that the
 * shopper is browsing again, which is what `/products` is for.
 */
export const ADD_ON_LIMIT = 4;

export interface AddOnOptions {
  readonly locale: Locale;
  /** The product whose page this is — a page never offers itself as an add-on. */
  readonly excludeProductId?: string;
  readonly limit?: number;
}

/**
 * Add-ons for the current page, or an EMPTY LIST if anything at all went wrong.
 *
 * THE CATCH IS THE FEATURE. This runs on the product detail page — the page
 * that sells — and an add-on strip is an upsell, not the product. An API blip,
 * a schema drift, a timeout: none of them may take the buy button down with
 * them, so every failure degrades to "no strip" rather than propagating into
 * the page's render. That is also why it swallows the error rather than
 * rethrowing a narrower one: there is no caller who could do anything with it.
 *
 * Reads the WHOLE catalog (`fetchAllProducts` follows the cursor to
 * exhaustion), because add-ons are a handful of rows scattered through it and
 * one page of results is not guaranteed to contain them. Both the request and
 * its pages are cached under the `products` tag with the same 60-second ISR
 * window as everything else on this page, so a warm render costs nothing.
 */
export async function fetchAddOns({
  locale,
  excludeProductId,
  limit = ADD_ON_LIMIT,
}: AddOnOptions): Promise<readonly PublicProduct[]> {
  try {
    const all = await fetchAllProducts({ sort: "name", locale });

    return all
      .filter((product) => !product.listed)
      .filter((product) => product.id !== excludeProductId)
      // A product whose every variant is inactive or sold out with no backorder
      // has nothing to add. Offering it renders a card whose only control is a
      // disabled button — an advertisement for something we cannot sell.
      .filter((product) => product.variants.some(isPurchasable))
      .slice(0, limit);
  } catch {
    return [];
  }
}
