import type { Locale } from "@nexum/contracts";
import { intlLocale } from "./discount-display";

/**
 * A partner's commission rate is stored as integer BASIS POINTS (1500 = 15%)
 * and edited as a percentage string. These convert between the two with
 * string arithmetic only, so "15.5" is exactly 1550 — never 1549.9999.
 */

/** "15" / "15.5" / "15,25" → 1500 / 1550 / 1525. Null for anything else or outside 0–100%. */
export function percentToBps(input: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(input.trim());
  if (match === null) return null;
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? "").padEnd(2, "0"));
  const bps = whole * 100 + fraction;
  return bps <= 10_000 ? bps : null;
}

/** 1500 → "15", 1550 → "15.5", 1525 → "15.25" — the form's input value. */
export function bpsToPercentInput(bps: number): string {
  const whole = Math.trunc(bps / 100);
  const fraction = String(bps % 100).padStart(2, "0").replace(/0+$/, "");
  return fraction.length === 0 ? String(whole) : `${String(whole)}.${fraction}`;
}

/** 1500 → "15 %" (es) / "15%" (en), for display. */
export function formatCommissionRate(bps: number, locale: Locale): string {
  return new Intl.NumberFormat(intlLocale(locale), {
    style: "percent",
    maximumFractionDigits: 2,
  }).format(bps / 10_000);
}
