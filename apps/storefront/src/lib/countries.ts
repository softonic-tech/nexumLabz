import type { Locale } from "@nexum/contracts";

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
 * The seeded zones cover ES plus PT/FR/DE/IT/NL/BE/IE; the wider EU/EEA set is
 * listed because adding a zone should not require a storefront deploy.
 */
export const DESTINATION_COUNTRIES: readonly string[] = [
  "ES",
  "PT",
  "FR",
  "DE",
  "IT",
  "NL",
  "BE",
  "IE",
  "AT",
  "DK",
  "FI",
  "SE",
  "PL",
  "CZ",
  "SK",
  "SI",
  "HR",
  "HU",
  "RO",
  "BG",
  "GR",
  "EE",
  "LV",
  "LT",
  "LU",
  "MT",
  "CY",
  "NO",
  "IS",
  "LI",
  "CH",
  "GB",
];

/**
 * Country names in the active locale, sorted the way that locale sorts.
 *
 * `Intl.DisplayNames`, NOT a hand-maintained `{ ES: "España", … }` table in
 * `messages/*.json`. Thirty-two countries times two languages is sixty-four
 * strings that would have to be translated, reviewed and kept in step with every
 * new shipping zone; the platform ships an authoritative, already-translated
 * copy of exactly that data. This is not a violation of "never hardcode
 * user-visible text" — nothing is hardcoded, the runtime supplies the copy for
 * whatever locale it is asked for.
 *
 * `localeCompare` with the same locale matters as much as the names: an
 * alphabetical sort of Spanish names under English collation puts "España" in
 * the wrong place, and a shopper scanning for their country gives up.
 */
export function countryOptions(
  locale: Locale,
): readonly { readonly code: string; readonly name: string }[] {
  const names = new Intl.DisplayNames([locale], { type: "region" });

  return DESTINATION_COUNTRIES.map((code) => ({
    code,
    // `of` returns undefined for a code the runtime does not know; the code
    // itself is a worse label than a name but a far better one than "undefined".
    name: names.of(code) ?? code,
  })).sort((a, b) => a.name.localeCompare(b.name, locale));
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
 * list like this one for exactly that reason. Only the NAMES come from the
 * runtime (`Intl.DisplayNames`, below) — the codes are the one thing that
 * has to be a table.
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

export function worldCountryOptions(
  locale: Locale,
): readonly { readonly code: string; readonly name: string }[] {
  const names = new Intl.DisplayNames([locale], { type: "region" });

  return ALL_COUNTRY_CODES.map((code) => ({
    code,
    name: names.of(code) ?? code,
  })).sort((a, b) => a.name.localeCompare(b.name, locale));
}
