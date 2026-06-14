import type { ProductPrices } from "@/lib/types";

/** Format a minor-unit amount string ("4999") as a currency string ("$49.99"). */
export function formatAmount(
  minorAmount: string,
  minorUnit: number,
  currencyCode: string,
): string {
  const units = parseInt(minorAmount || "0", 10) / 10 ** minorUnit;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currencyCode,
  }).format(units);
}

/** Format a Store API prices block; null when prices are absent. */
export function formatPrice(prices: ProductPrices | null | undefined): string | null {
  if (!prices) return null;
  return formatAmount(prices.price, prices.currency_minor_unit, prices.currency_code);
}
