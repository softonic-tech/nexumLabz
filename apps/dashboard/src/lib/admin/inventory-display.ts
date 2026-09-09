import { localeSchema, type InventoryRow, type Locale } from "@nexum/contracts";
import type { Tone } from "@/components/admin/primitives";

/**
 * Pure display logic for the stock list.
 *
 * It lives outside the route module for the same reason the coupon list's does:
 * `page.tsx` reaches `createServerApiClient` → `lib/session/server.ts`, which
 * throws if it is ever pulled into client code. That guard is correct, and it
 * also makes anything defined beside it untestable from jsdom.
 */

/**
 * What an operator needs to know at a glance, derived rather than stored.
 *
 * UNTRACKED IS FIRST AND IS NOT A STOCK LEVEL. A variant with no inventory record
 * shows zero everywhere, which reads as "sold out" — but sold out is fixed by
 * restocking and this is fixed by creating the record. Ranking it above the
 * numeric states is what stops the two being confused.
 */
export type StockState = "untracked" | "out" | "low" | "backorder" | "ok";

export const STOCK_TONE: Readonly<Record<StockState, Tone>> = {
  untracked: "danger",
  out: "danger",
  low: "warning",
  backorder: "progress",
  ok: "positive",
};

export function resolveStockState(row: InventoryRow): StockState {
  if (!row.tracked) {
    return "untracked";
  }
  if (row.available <= 0) {
    // Checked BEFORE backorder: a backorder-enabled variant at zero is still
    // sellable, but an operator scanning for problems should see the zero.
    return row.allowBackorder ? "backorder" : "out";
  }
  if (row.available <= row.lowStockThreshold && !row.allowBackorder) {
    return "low";
  }
  return "ok";
}

/** Narrows a route param to the locale union, falling back to the default. */
export function asLocale(raw: string): Locale {
  const parsed = localeSchema.safeParse(raw);
  return parsed.success ? parsed.data : "es";
}

/**
 * `searchParams` values are `string | string[] | undefined`. A repeated query
 * key arrives as an ARRAY, and passing that straight into a query string
 * serialises as "a,b" — which the API then rejects as one malformed value.
 */
export function single(raw: string | string[] | undefined): string | undefined {
  if (Array.isArray(raw)) return raw[0];
  return raw;
}
