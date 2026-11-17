import type { Promotion } from "@nexum/contracts";

/** The variant facts that decide whether a unit earns a free one. */
export interface BuyOneGetOneSubject {
  /** LIVE catalogue price at quantity one. A free variant earns nothing. */
  readonly priceGross: number;
  /** `product.listed`: catalogue products only — add-ons are unlisted. */
  readonly isListed: boolean;
  /** A pack's own price-holding variant; never a cart line, never earns. */
  readonly isPackVariant: boolean;
}

/**
 * Units of the same variant the 2x1 gives free with `quantity` bought.
 *
 * ONE PER UNIT, of every CATALOGUE product: a pack's component lines earn
 * like any other line, so a pack bought is a pack free. Add-ons — the free
 * 3 ml bacteriostatic water, the paid 10 ml one, syringes, wipes — are
 * unlisted products and earn nothing ("excludes bacteriostatic water").
 *
 * ONE FUNCTION for the cart (what it shows and weighs), the order (which
 * zero-priced lines it writes) and the free-add-on allowance (a free vial
 * earns its own free water), so the three cannot disagree.
 */
export function buyOneGetOneFreeUnits(
  promotion: Promotion | null,
  variant: BuyOneGetOneSubject,
  quantity: number,
): number {
  if (promotion?.kind !== "BUY_ONE_GET_ONE") return 0;
  if (!variant.isListed || variant.isPackVariant || variant.priceGross <= 0) return 0;
  return quantity;
}
