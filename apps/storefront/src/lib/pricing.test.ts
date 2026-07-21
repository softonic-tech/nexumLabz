import { describe, expect, it } from "vitest";
import { formatAmount, formatPrice } from "@/lib/pricing";
import type { ProductPrices } from "@/lib/types";

const eur = (price: string): ProductPrices => ({
  price,
  regular_price: price,
  sale_price: price,
  currency_code: "EUR",
  currency_symbol: "€",
  currency_minor_unit: 2,
});

// Assertions match on the NUMBER part only (grouping + decimal separator), which
// is stable across ICU versions; the currency-symbol spacing (nbsp variants) is
// not, so it is checked separately with `toContain("€")`.
// 1_234_567 minor = 12,345.67 — five integer digits, so the grouping separator
// is exercised (Spanish CLDR uses minimumGroupingDigits: 2, which suppresses it
// on four-digit numbers). This is exactly where the old hardcoded "en-US"
// diverged from the store's Spanish default.
describe("formatAmount", () => {
  it("formats EUR minor units for the Spanish locale (grouping '.', decimal ',')", () => {
    const out = formatAmount("1234567", "EUR", "es");
    expect(out).toContain("12.345,67");
    expect(out).toContain("€");
  });

  it("formats EUR minor units for the English locale (grouping ',', decimal '.')", () => {
    const out = formatAmount("1234567", "EUR", "en");
    expect(out).toContain("12,345.67");
    expect(out).toContain("€");
  });

  it("degrades to an empty string on a malformed amount rather than a free product", () => {
    expect(formatAmount("", "EUR", "es")).toBe("");
    expect(formatAmount("not-a-number", "EUR", "es")).toBe("");
    // A decimal point means the upstream value is in MAJOR units — reject it too.
    expect(formatAmount("49.99", "EUR", "es")).toBe("");
  });
});

describe("formatPrice", () => {
  it("formats a Store API prices block in the active locale", () => {
    expect(formatPrice(eur("1234567"), "es")).toContain("12.345,67");
    expect(formatPrice(eur("1234567"), "en")).toContain("12,345.67");
  });

  it("returns null for null/undefined prices", () => {
    expect(formatPrice(null, "es")).toBeNull();
    expect(formatPrice(undefined, "es")).toBeNull();
  });
});
