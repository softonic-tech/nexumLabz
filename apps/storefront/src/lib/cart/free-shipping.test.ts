import { describe, expect, it } from "vitest";
import { toMinor } from "@nexum/money";

import { freeShippingProgress } from "@/lib/cart/free-shipping";

const EUR_250 = { amount: toMinor(25_000), currency: "EUR" };

function totals(subtotal: number, discountTotal = 0) {
  return {
    currency: "EUR",
    subtotal: toMinor(subtotal),
    discountTotal: toMinor(discountTotal),
  };
}

describe("freeShippingProgress", () => {
  it("reports what is still missing below the threshold", () => {
    expect(freeShippingProgress(totals(20_000), EUR_250)).toEqual({
      kind: "remaining",
      remaining: 5_000,
    });
  });

  it("is one cent short at 24 999", () => {
    expect(freeShippingProgress(totals(24_999), EUR_250)).toEqual({
      kind: "remaining",
      remaining: 1,
    });
  });

  it("qualifies at exactly the threshold and above", () => {
    expect(freeShippingProgress(totals(25_000), EUR_250)).toEqual({ kind: "qualified" });
    expect(freeShippingProgress(totals(25_001), EUR_250)).toEqual({ kind: "qualified" });
  });

  it("measures AFTER the discount, as the API does", () => {
    // €260 of lines, €20 off: a €240 order, €10 short.
    expect(freeShippingProgress(totals(26_000, 2_000), EUR_250)).toEqual({
      kind: "remaining",
      remaining: 1_000,
    });
  });

  it("is null when there is no destination-independent threshold", () => {
    expect(freeShippingProgress(totals(20_000), null)).toBeNull();
  });

  it("is null when the threshold is in another currency — no cross-currency promise", () => {
    expect(
      freeShippingProgress(totals(20_000), { amount: toMinor(25_000), currency: "GBP" }),
    ).toBeNull();
  });
});
