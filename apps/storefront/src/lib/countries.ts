import { DESTINATION_COUNTRY_CODES, type Locale } from "@nexum/contracts";

import { COUNTRY_NAMES, COUNTRY_ORDER } from "./countries.data";

/**
 * The destinations the checkout country selector offers.
 *
 * WHY A LIST AND NOT A LOOKUP. There is no "countries we ship to" endpoint, and
 * inventing one would duplicate the shipping-zone table the API already owns.
 * `POST /v1/shipping/quote` is the authority: it answers
 * `destinationServed: false` with a 200 for a country we do not serve, which the
 * contract models as an ORDINARY ANSWER rather than an error precisely so a
 * dropdown can offer a country and let the server say no. So this list is a
 * convenience for the shopper, never a claim — the checkout still cannot proceed
 * without a `shippingMethodId` the server issued.
 *
 * DEFINED IN @nexum/contracts (`DESTINATION_COUNTRY_CODES`), re-exported here:
 * the dashboard's shipping-zone editor offers exactly these countries and the
 * API refuses a zone claiming any other, so the list the shopper picks from and
 * the list a zone may cover are one list (spec 2026-09-24-sendcloud-shipping
 * §7a). Adding a zone still needs no storefront deploy; widening THIS list does.
 */
export const DESTINATION_COUNTRIES: readonly string[] = DESTINATION_COUNTRY_CODES;

/** One row of a country `<select>`: the ISO code and its label in one locale. */
export interface CountryOption {
  readonly code: string;
  readonly name: string;
}

const NAMES_BY_CODE: ReadonlyMap<string, (typeof COUNTRY_NAMES)[number]> = new Map(
  COUNTRY_NAMES.map((row) => [row.code, row]),
);

/**
 * The offered `codes`, labelled and ordered for `locale` from the STATIC table in
 * `./countries.data.ts`.
 *
 * NEVER `Intl.DisplayNames` / `localeCompare` HERE. Both read the runtime's ICU
 * data, and every list this module builds is rendered twice — prerendered in
 * Node, then hydrated in the browser. Safari / iOS ship different CLDR data, so
 * a label or sort position could differ and React would discard the server HTML
 * (on /affiliate that left header navigation dead — spec 2026-09-24 §2). The
 * table is the same bytes on both sides. It was generated from
 * `Intl.DisplayNames` once, so the names are still the platform's translations;
 * they are just no longer computed per render.
 */
function optionsFor(codes: readonly string[], locale: Locale): readonly CountryOption[] {
  const wanted = new Set(codes);
  return COUNTRY_ORDER[locale]
    .filter((code) => wanted.has(code))
    .map((code) => ({ code, name: NAMES_BY_CODE.get(code)?.[locale] ?? code }));
}

/**
 * Country names in the active locale, sorted the way that locale sorts.
 *
 * From the generated table, NOT a hand-maintained `{ ES: "España", … }` block
 * in `messages/*.json`: the names were produced once from `Intl.DisplayNames`,
 * so nobody translates or reviews them by hand, and the per-locale order was
 * produced with `localeCompare` in that locale — an alphabetical sort of
 * Spanish names under English collation puts "España" in the wrong place, and a
 * shopper scanning for their country gives up.
 */
export function countryOptions(locale: Locale): readonly CountryOption[] {
  return optionsFor(DESTINATION_COUNTRIES, locale);
}

/**
 * Every ISO-3166-1 alpha-2 country code, for the affiliate application form.
 *
 * DELIBERATELY NOT `DESTINATION_COUNTRIES` ABOVE. That list is scoped to
 * where the STORE SHIPS — a real, narrow constraint a shopper's address must
 * satisfy. An affiliate applicant is not buying anything and can be based
 * anywhere in the world; offering only the ~31 shipping zones would silently
 * tell every applicant outside the EU/EEA the program does not want them.
 *
 * A STATIC LIST, NOT AN `Intl` LOOKUP — `Intl.supportedValuesOf` (the
 * mechanism `DESTINATION_COUNTRIES`'s own comment gestures at for names)
 * only recognises `"calendar" | "collation" | "currency" |
 * "numberingSystem" | "timeZone" | "unit"` per ECMA-402; `"region"` is not a
 * valid key and throws `RangeError: Invalid key`. There is no runtime API
 * that enumerates countries — every country picker in existence embeds a
 * list like this one for exactly that reason. The names and the per-locale
 * order live in `./countries.data.ts`, generated once from these codes.
 */
export const ALL_COUNTRY_CODES: readonly string[] = [
  "AD", "AE", "AF", "AG", "AI", "AL", "AM", "AO", "AQ", "AR", "AS", "AT", "AU", "AW", "AX", "AZ",
  "BA", "BB", "BD", "BE", "BF", "BG", "BH", "BI", "BJ", "BL", "BM", "BN", "BO", "BQ", "BR", "BS",
  "BT", "BV", "BW", "BY", "BZ",
  "CA", "CC", "CD", "CF", "CG", "CH", "CI", "CK", "CL", "CM", "CN", "CO", "CR", "CU", "CV", "CW",
  "CX", "CY", "CZ",
  "DE", "DJ", "DK", "DM", "DO", "DZ",
  "EC", "EE", "EG", "EH", "ER", "ES", "ET",
  "FI", "FJ", "FK", "FM", "FO", "FR",
  "GA", "GB", "GD", "GE", "GF", "GG", "GH", "GI", "GL", "GM", "GN", "GP", "GQ", "GR", "GS", "GT",
  "GU", "GW", "GY",
  "HK", "HM", "HN", "HR", "HT", "HU",
  "ID", "IE", "IL", "IM", "IN", "IO", "IQ", "IR", "IS", "IT",
  "JE", "JM", "JO", "JP",
  "KE", "KG", "KH", "KI", "KM", "KN", "KP", "KR", "KW", "KY", "KZ",
  "LA", "LB", "LC", "LI", "LK", "LR", "LS", "LT", "LU", "LV", "LY",
  "MA", "MC", "MD", "ME", "MF", "MG", "MH", "MK", "ML", "MM", "MN", "MO", "MP", "MQ", "MR", "MS",
  "MT", "MU", "MV", "MW", "MX", "MY", "MZ",
  "NA", "NC", "NE", "NF", "NG", "NI", "NL", "NO", "NP", "NR", "NU", "NZ",
  "OM",
  "PA", "PE", "PF", "PG", "PH", "PK", "PL", "PM", "PN", "PR", "PS", "PT", "PW", "PY",
  "QA",
  "RE", "RO", "RS", "RU", "RW",
  "SA", "SB", "SC", "SD", "SE", "SG", "SH", "SI", "SJ", "SK", "SL", "SM", "SN", "SO", "SR", "SS",
  "ST", "SV", "SX", "SY", "SZ",
  "TC", "TD", "TF", "TG", "TH", "TJ", "TK", "TL", "TM", "TN", "TO", "TR", "TT", "TV", "TW", "TZ",
  "UA", "UG", "UM", "US", "UY", "UZ",
  "VA", "VC", "VE", "VG", "VI", "VN", "VU",
  "WF", "WS",
  "YE", "YT",
  "ZA", "ZM", "ZW",
];

/** Every country, named and ordered for `locale` — see `optionsFor` above. */
export function worldCountryOptions(locale: Locale): readonly CountryOption[] {
  return optionsFor(ALL_COUNTRY_CODES, locale);
}
