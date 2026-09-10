import type { PublicProduct } from "@nexum/contracts";
import { fetchProductAddOns } from "@/lib/api";
import { isPurchasable } from "./view";

/**
 * The ADD-ONS a product page offers.
 *
 * An add-on is a product with `listed: false`: deliberately absent from the
 * catalog index, but a perfectly normal ACTIVE product with a slug, a detail
 * page and variants a shopper can buy. Bacteriostatic water, syringes, an extra
 * scoop — things nobody browses for and everybody needs at checkout.
 *
 * PER PRODUCT NOW, NOT A GLOBAL POOL. This used to read the whole catalogue and
 * post-filter `!product.listed`, which had two problems. The small one is that
 * every page offered the same four add-ons, so a peptide and a powder were sold
 * the same accessories. The large one is that it stopped working: `listPublic`
 * pins `listed: true` server-side, so the list it filtered could no longer
 * contain a single unlisted row and the strip has been silently empty in
 * production ever since. The header this file used to carry predicted exactly
 * that and asked for both halves to land together; only one did.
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
  /** The product whose page this is. Its `addOns` say what to fetch, and whether to. */
  readonly product: PublicProduct;
  readonly limit?: number;
}

/**
 * Add-ons for the current page, or an EMPTY LIST if anything at all went wrong.
 *
 * THE CATCH IS THE FEATURE. This runs on the page that sells, and an add-on
 * strip is an upsell, not the product. An API blip, a schema drift, a timeout:
 * none of them may take the buy button down with them, so every failure
 * degrades to "no strip" rather than propagating into the page's render. That
 * is also why it swallows rather than rethrowing something narrower — there is
 * no caller who could do anything with it.
 *
 * NO REQUEST AT ALL when the product names no add-ons, which is most products.
 * The refs travel on the product the page has already fetched, so the common
 * case costs nothing — and on an API that predates the join table the contract
 * defaults them to `[]`, which means an old server simply yields no strip
 * rather than an error.
 */
export async function fetchAddOns({
  product,
  limit = ADD_ON_LIMIT,
}: AddOnOptions): Promise<readonly PublicProduct[]> {
  if (product.addOns.length === 0) {
    return [];
  }

  try {
    const addOns = await fetchProductAddOns(product.slug);

    return (
      addOns
        // A product whose every variant is inactive or sold out with no
        // backorder has nothing to add. The API filters these too; this stays
        // as a second line of defence, because the promise this function makes
        // to its caller should not rest on an invariant it cannot see.
        .filter((addOn) => addOn.variants.some(isPurchasable))
        .slice(0, limit)
    );
  } catch {
    return [];
  }
}
