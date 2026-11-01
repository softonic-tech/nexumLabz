import { afterEach, describe, expect, it, vi } from "vitest";
import { countryCodeSchema } from "@nexum/contracts";

import {
  ALL_COUNTRY_CODES,
  DESTINATION_COUNTRIES,
  countryOptions,
  worldCountryOptions,
} from "@/lib/countries";
import { COUNTRY_NAMES, COUNTRY_ORDER } from "@/lib/countries.data";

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
 * The NAMES and ORDER must be identical on the server and in the browser. They
 * come from the static table in `countries.data.ts` (generated once from
 * `Intl.DisplayNames` + `localeCompare`), never from the runtime's ICU data at
 * render: Node's prerender and Safari's hydration disagreed, React threw the
 * server HTML away, and header navigation died after /affiliate (spec
 * 2026-09-24 §2). Order still matters: "España" belongs under E in Spanish.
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

  it("sorts by the ACTIVE locale's names, not by code", () => {
    // "España" sorts under E in Spanish; in English "Spain" sits between
    // "Slovenia" and "Sweden".
    const spanish = countryOptions("es").map((entry) => entry.name);
    expect(spanish.slice(0, 3)).toEqual(["Alemania", "Austria", "Bélgica"]);
    expect(spanish.indexOf("España")).toBe(spanish.indexOf("Eslovenia") + 1);

    const english = countryOptions("en").map((entry) => entry.name);
    expect(english.slice(0, 3)).toEqual(["Austria", "Belgium", "Bulgaria"]);
    expect(english.indexOf("Spain")).toBe(english.indexOf("Slovenia") + 1);
    expect(english.indexOf("Sweden")).toBe(english.indexOf("Spain") + 1);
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

  it("sorts by the ACTIVE locale's names, not by code", () => {
    const spanish = worldCountryOptions("es");
    expect(spanish.slice(0, 3)).toEqual([
      { code: "AF", name: "Afganistán" },
      { code: "AL", name: "Albania" },
      { code: "DE", name: "Alemania" },
    ]);
    expect(spanish.at(-1)).toEqual({ code: "ZW", name: "Zimbabue" });

    const english = worldCountryOptions("en");
    expect(english.slice(0, 3)).toEqual([
      { code: "AF", name: "Afghanistan" },
      // Å collates with A, not after Z — code-point order would get this wrong.
      { code: "AX", name: "Åland Islands" },
      { code: "AL", name: "Albania" },
    ]);
    expect(english.at(-1)).toEqual({ code: "ZW", name: "Zimbabwe" });
  });

  it("offers every code in ALL_COUNTRY_CODES, once, in all locales", () => {
    for (const locale of ["es", "en", "fr", "nl"] as const) {
      expect(worldCountryOptions(locale).map((entry) => entry.code).sort()).toEqual(
        [...ALL_COUNTRY_CODES].sort(),
      );
    }
  });

  it("never labels an option `undefined`", () => {
    for (const option of worldCountryOptions("en")) {
      expect(option.name.length).toBeGreaterThan(0);
      expect(option.name).not.toBe("undefined");
    }
  });
});

describe("the static country table", () => {
  it("names exactly the codes offered, and orders each locale over all of them", () => {
    // Adding a code to ALL_COUNTRY_CODES without a row and an order position
    // would silently label it with its bare code; fail here instead.
    const offered = [...ALL_COUNTRY_CODES].sort();
    expect(COUNTRY_NAMES.map((row) => row.code).sort()).toEqual(offered);
    expect([...COUNTRY_ORDER.es].sort()).toEqual(offered);
    expect([...COUNTRY_ORDER.en].sort()).toEqual(offered);
  });

  it("covers every checkout destination", () => {
    const named = new Set(COUNTRY_NAMES.map((row) => row.code));
    expect(DESTINATION_COUNTRIES.filter((code) => !named.has(code))).toEqual([]);
  });
});

describe("determinism across runtimes (spec 2026-09-24 §2)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does not consult the runtime's Intl data at all", () => {
    // Capture the real output first, then make every ICU-backed path throw.
    // A browser whose CLDR differs from Node's must get the SAME list the
    // prerender produced, which is only guaranteed if Intl is never asked.
    const world = { es: worldCountryOptions("es"), en: worldCountryOptions("en") };
    const checkout = { es: countryOptions("es"), en: countryOptions("en") };

    const RealIntl = Intl;
    vi.stubGlobal("Intl", {
      ...RealIntl,
      DisplayNames: class {
        constructor() {
          throw new Error("Intl.DisplayNames must not be called at render");
        }
      },
      Collator: class {
        constructor() {
          throw new Error("Intl.Collator must not be called at render");
        }
      },
    });
    vi.spyOn(String.prototype, "localeCompare").mockImplementation(() => {
      throw new Error("localeCompare must not be called at render");
    });

    expect(worldCountryOptions("es")).toEqual(world.es);
    expect(worldCountryOptions("en")).toEqual(world.en);
    expect(countryOptions("es")).toEqual(checkout.es);
    expect(countryOptions("en")).toEqual(checkout.en);
  });
});
