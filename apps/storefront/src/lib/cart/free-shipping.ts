import type { CartTotals, Money } from "@nexum/contracts";
import { ZERO, subtract, type Minor } from "@nexum/money";

/**
 * How far a cart is from free shipping, for DISPLAY only.
 *
 * The basis is the cart's subtotal AFTER discount (`subtotal - discountTotal`,
 * both already restricted to counted lines by the API) — the same figure the
 * API's `qualifyingSubtotal` computes for the shipping quote and for checkout.
 * This mirrors it so the hint says what checkout will do; it decides nothing,
 * because the API recomputes the shipping charge itself.
 *
 * Null when there is nothing truthful to say: no store-wide threshold, or one in
 * a different currency from the cart.
 */
export type FreeShippingProgress =
  | { readonly kind: "qualified" }
  | { readonly kind: "remaining"; readonly remaining: Minor };

export function freeShippingProgress(
  totals: Pick<CartTotals, "currency" | "subtotal" | "discountTotal">,
  threshold: Money | null,
): FreeShippingProgress | null {
  if (threshold === null || threshold.currency !== totals.currency) {
    return null;
  }
  const basis =
    totals.discountTotal >= totals.subtotal ? ZERO : subtract(totals.subtotal, totals.discountTotal);
  if (basis >= threshold.amount) {
    return { kind: "qualified" };
  }
  return { kind: "remaining", remaining: subtract(threshold.amount, basis) };
}
