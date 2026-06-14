import { describe, expect, it } from "vitest";
import { formatAmount, formatPrice } from "@/lib/pricing";
import type { ProductPrices } from "@/lib/types";

const usd = (price: string): ProductPrices => ({
  price,
  regular_price: price,
  sale_price: price,
  currency_code: "USD",
  currency_symbol: "$",
  currency_minor_unit: 2,
});

describe("formatAmount", () => {
  it("converts minor units to a currency string", () => {
    expect(formatAmount("4999", 2, "USD")).toBe("$49.99");
  });

  it("handles zero and empty strings", () => {
    expect(formatAmount("0", 2, "USD")).toBe("$0.00");
    expect(formatAmount("", 2, "USD")).toBe("$0.00");
  });

  it("respects the minor unit", () => {
    expect(formatAmount("4999", 0, "JPY")).toBe("¥4,999");
  });
});

describe("formatPrice", () => {
  it("formats a Store API prices block", () => {
    expect(formatPrice(usd("129900"))).toBe("$1,299.00");
  });

  it("returns null for null/undefined prices", () => {
    expect(formatPrice(null)).toBeNull();
    expect(formatPrice(undefined)).toBeNull();
  });
});
