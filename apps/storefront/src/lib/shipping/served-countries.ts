import type { Locale } from "@nexum/contracts";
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

/**
 * The languages in which "<product> delivered to <country>" has a page of its
 * own (`/buy/<country>/<product>`).
 *
 * ONLY WHERE THE PRODUCT PAGE DOES NOT ALREADY ANSWER THAT SEARCH. The French
 * product page is titled "Acheter X en France", the Spanish one "…en España",
 * the Dutch one "…in Nederland": a France page in French would be a second
 * page for the same search, competing with the first. So a country gets these
 * pages in the languages its buyers search in that no product page claims —
 * Belgium in French and Dutch, Luxembourg in French — and, where the store has
 * no version in the country's language, in English.
 */
export const COUNTRY_PRODUCT_LOCALES = {
  belgium: ["fr", "nl"],
  luxembourg: ["fr"],
  germany: ["en"],
  italy: ["en"],
  portugal: ["en"],
} as const satisfies Partial<Record<ServedCountrySlug, readonly Locale[]>>;

export type ProductCountrySlug = keyof typeof COUNTRY_PRODUCT_LOCALES;

export function isProductCountry(slug: string): slug is ProductCountrySlug {
  return Object.hasOwn(COUNTRY_PRODUCT_LOCALES, slug);
}

/** The countries with a `/buy/<country>/<product>` page in `locale`. */
export function productCountries(locale: Locale): readonly ServedCountry[] {
  return SERVED_COUNTRIES.filter((country) => {
    if (!isProductCountry(country.slug)) return false;
    const locales: readonly Locale[] = COUNTRY_PRODUCT_LOCALES[country.slug];
    return locales.includes(locale);
  });
}
