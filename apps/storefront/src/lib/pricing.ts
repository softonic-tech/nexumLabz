import { formatMoney, tryParseMinorUnitString } from "@nexum/money";
import type { ProductPrices } from "@/lib/types";

/**
 * Storefront price formatting.
 *
 * This is a thin Woo-shape adapter over `@nexum/money`, the single money
 * implementation. Two defects of the old inline version are fixed here:
 *
 *  1. It hardcoded `Intl.NumberFormat("en-US")`, so a Spanish-default EU store
 *     rendered "1,234.56" where its audience expects "1.234,56". Formatting is
 *     now driven by the ACTIVE locale — `es` yields "1.234,56 €", `en` yields
 *     "€1,234.56" — so every call site must pass the locale it is rendering in.
 *  2. It parsed Woo's minor-unit string with `parseInt(x || "0")`, silently
 *     turning "" / "abc" into a FREE product. `tryParseMinorUnitString` rejects a
 *     malformed amount; the render degrades (null / empty string) rather than
 *     inventing a price.
 *
 * `@nexum/money` derives the minor-unit exponent from the ISO currency code, so
 * Woo's `currency_minor_unit` is no longer needed at the call site.
 */

/** Narrow a route `locale` string to the two the store supports; default `en`. */
function localeOf(locale: string): "es" | "en" {
  return locale === "es" ? "es" : "en";
}

function format(minorAmount: string, currencyCode: string, locale: string): string | null {
  const amount = tryParseMinorUnitString(minorAmount);
  if (amount === null) return null;
  return formatMoney(amount, currencyCode, localeOf(locale));
}

/**
 * Format a minor-unit amount string ("4999") as a localized currency string.
 * Returns "" when the amount is malformed, so a broken upstream value renders
 * as blank rather than as a zero price.
 */
export function formatAmount(
  minorAmount: string,
  currencyCode: string,
  locale: string,
): string {
  return format(minorAmount, currencyCode, locale) ?? "";
}

/** Format a Store API prices block; null when prices are absent or malformed. */
export function formatPrice(
  prices: ProductPrices | null | undefined,
  locale: string,
): string | null {
  if (!prices) return null;
  return format(prices.price, prices.currency_code, locale);
}
