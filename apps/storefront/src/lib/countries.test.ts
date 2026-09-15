import { describe, expect, it } from "vitest";
import { countryCodeSchema } from "@nexum/contracts";

import { DESTINATION_COUNTRIES, countryOptions, worldCountryOptions } from "@/lib/countries";

/**
 * The checkout country selector.
 *
 * TWO PROPERTIES ARE WORTH PROTECTING, and neither is "the list is long".
 *
 * The CODES must be exactly what the API accepts. They travel into
 * `POST /v1/shipping/quote` and onto the order address, and a malformed entry
 * (`UK` for `GB`, a lowercase code) is rejected at the last step of the funnel
 * by a customer who has already typed their address.
 *
 * The NAMES must come from `Intl.DisplayNames` and be sorted with the same
 * locale's collation. Both halves matter: an alphabetical sort of Spanish names
 * under English rules puts "España" in the wrong place, and a shopper scanning
 * for their country in a list of thirty-two gives up rather than scrolling back.
 */

describe("DESTINATION_COUNTRIES", () => {
  it("holds only codes the API's own schema accepts", () => {
    // `countryCodeSchema` is what validates the shipping quote and the order
    // address, so a code that fails here fails at checkout.
    const rejected = DESTINATION_COUNTRIES.filter(
      (code) => !countryCodeSchema.safeParse(code).success,
    );
    expect(rejected).toEqual([]);
  });

  it("contains no duplicates", () => {
    expect(new Set(DESTINATION_COUNTRIES).size).toBe(DESTINATION_COUNTRIES.length);
  });

  it("covers every seeded shipping zone", () => {
    // The seed serves ES plus PT/FR/DE/IT/NL/BE/IE. A zone the dropdown cannot
    // offer is a zone no customer can buy from, with nothing failing anywhere.
    for (const code of ["ES", "PT", "FR", "DE", "IT", "NL", "BE", "IE"]) {
      expect(DESTINATION_COUNTRIES).toContain(code);
    }
  });
});

describe("countryOptions", () => {
  it("translates the names rather than hardcoding them in the message catalogue", () => {
    const spanish = countryOptions("es");
    const english = countryOptions("en");

    expect(spanish.find((entry) => entry.code === "ES")?.name).toBe("España");
    expect(english.find((entry) => entry.code === "ES")?.name).toBe("Spain");
    expect(english.find((entry) => entry.code === "DE")?.name).toBe("Germany");
  });

  it("offers every destination, once", () => {
    expect(countryOptions("es")).toHaveLength(DESTINATION_COUNTRIES.length);
    expect(countryOptions("es").map((entry) => entry.code).sort()).toEqual(
      [...DESTINATION_COUNTRIES].sort(),
    );
  });

  it("sorts with the ACTIVE locale's collation, not with code-point order", () => {
    // "España" sorts under E in Spanish; a naive sort of the English names would
    // put "Spain" between "Slovenia" and "Sweden" instead.
    const spanish = countryOptions("es").map((entry) => entry.name);
    const expected = [...spanish].sort((a, b) => a.localeCompare(b, "es"));
    expect(spanish).toEqual(expected);

    const english = countryOptions("en").map((entry) => entry.name);
    expect(english).toEqual([...english].sort((a, b) => a.localeCompare(b, "en")));
  });

  it("never labels an option `undefined`", () => {
    // `Intl.DisplayNames.of` returns undefined for a code the runtime does not
    // know. The code itself is a poor label and a far better one than that.
    for (const option of countryOptions("en")) {
      expect(option.name.length).toBeGreaterThan(0);
      expect(option.name).not.toBe("undefined");
    }
  });
});

describe("worldCountryOptions", () => {
  it("is NOT scoped to where the store ships — an affiliate can be anywhere", () => {
    // A country nowhere near DESTINATION_COUNTRIES's EU/EEA-ish set. If this
    // function ever regressed to reusing that list, this is the case that
    // would catch it.
    const codes = worldCountryOptions("en").map((entry) => entry.code);
    expect(codes).toContain("US");
    expect(codes).toContain("JP");
    expect(codes).toContain("BR");
    expect(codes.length).toBeGreaterThan(DESTINATION_COUNTRIES.length);
  });

  it("holds only codes the API's own schema accepts", () => {
    const rejected = worldCountryOptions("en").filter(
      (entry) => !countryCodeSchema.safeParse(entry.code).success,
    );
    expect(rejected).toEqual([]);
  });

  it("contains no duplicates", () => {
    const codes = worldCountryOptions("en").map((entry) => entry.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("sorts with the ACTIVE locale's collation, not with code-point order", () => {
    const spanish = worldCountryOptions("es").map((entry) => entry.name);
    expect(spanish).toEqual([...spanish].sort((a, b) => a.localeCompare(b, "es")));
  });

  it("never labels an option `undefined`", () => {
    for (const option of worldCountryOptions("en")) {
      expect(option.name.length).toBeGreaterThan(0);
      expect(option.name).not.toBe("undefined");
    }
  });
});
