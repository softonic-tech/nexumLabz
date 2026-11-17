import type { Promotion } from "@nexum/contracts";

import { buyOneGetOneFreeUnits } from "./buy-one-get-one";
import type { CartItemRecord, VariantSnapshot } from "./cart.repository";

/**
 * How many units each FREE line in a cart may hold.
 *
 * A free add-on (a variant priced at zero, e.g. the 3 ml bacteriostatic water)
 * comes ONE PER UNIT of a product that offers it: two vials of a peptide whose
 * page offers the water earn two free waters, and nothing else earns any. The
 * client's rule (November 2026), after shoppers were filling baskets with free
 * water from the cart's quantity stepper and the water's own product page.
 *
 * ENFORCED HERE, NOT IN THE STOREFRONT. The product page already adds one water
 * per vial, but the cart API takes any variant at any quantity, so the limit is
 * only real if the server computes it. `CartService` clamps every free line to
 * this allowance after each mutation and reports any excess it still finds as a
 * blocking problem, so checkout cannot charge a cart that breaks it.
 *
 * - FREE means the variant's LIVE catalogue price is zero. Only standalone
 *   lines are limited: a pack's lines are priced by the pack.
 * - EARNING units are lines of any priced variant (standalone or inside a pack)
 *   whose product has an add-on edge to the free variant's product — the same
 *   edge that puts the water on the peptide's page.
 * - A unit the 2x1 gives free earns too: one vial bought is two vials, and
 *   two free waters (the client's own example).
 * - The allowance is per add-on PRODUCT, so two free sizes of one add-on share
 *   it; it is handed out to free lines in cart order.
 *
 * Returns an entry for every free standalone line; a line absent from the map
 * is not limited.
 */
export function freeAddOnAllowance(
  items: readonly CartItemRecord[],
  variants: ReadonlyMap<string, VariantSnapshot>,
  promotion: Promotion | null,
): ReadonlyMap<string, number> {
  const earned = new Map<string, number>();
  for (const item of items) {
    const variant = variants.get(item.variantId);
    if (variant === undefined || variant.priceGross === 0) continue;
    const units = item.quantity + buyOneGetOneFreeUnits(promotion, variant, item.quantity);
    for (const addOnProductId of new Set(variant.addOnProductIds)) {
      earned.set(addOnProductId, (earned.get(addOnProductId) ?? 0) + units);
    }
  }

  const allowance = new Map<string, number>();
  for (const item of items) {
    const variant = variants.get(item.variantId);
    if (item.packInstanceId !== null || variant === undefined || variant.priceGross !== 0) continue;
    const remaining = earned.get(variant.productId) ?? 0;
    const allowed = Math.min(item.quantity, remaining);
    allowance.set(item.id, allowed);
    earned.set(variant.productId, remaining - allowed);
  }
  return allowance;
}
