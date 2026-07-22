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
