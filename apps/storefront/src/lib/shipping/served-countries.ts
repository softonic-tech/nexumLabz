import { toMinor, type Minor } from "@nexum/money";

/**
 * Where the store ships and what it costs, as the "Shipping & delivery" page
 * states it (`legal.shipping` in the message catalogs). The country pages and the
 * product structured data both read it from here; change it in the same commit
 * as that page's copy.
 */
export const SERVED_COUNTRIES = [
  { code: "BE", slug: "belgium" },
  { code: "FR", slug: "france" },
  { code: "DE", slug: "germany" },
  { code: "IT", slug: "italy" },
  { code: "LU", slug: "luxembourg" },
  { code: "NL", slug: "netherlands" },
  { code: "PT", slug: "portugal" },
  { code: "ES", slug: "spain" },
] as const;

export type ServedCountry = (typeof SERVED_COUNTRIES)[number];
export type ServedCountrySlug = ServedCountry["slug"];

export interface ShippingRate {
  readonly key: "pickup" | "ups";
  readonly gross: Minor;
  /** Business days after dispatch. */
  readonly transitDays: readonly [number, number];
}

export const SHIPPING_RATES: readonly ShippingRate[] = [
  { key: "pickup", gross: toMinor(895), transitDays: [3, 5] },
  { key: "ups", gross: toMinor(1999), transitDays: [2, 4] },
];

export const FREE_SHIPPING_FROM: Minor = toMinor(25_000);

/** Orders are dispatched within 24–48 h ("same day" when paid early). */
export const HANDLING_DAYS: readonly [number, number] = [0, 2];

export function findServedCountry(slug: string): ServedCountry | undefined {
  return SERVED_COUNTRIES.find((country) => country.slug === slug);
}
