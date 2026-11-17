import { describe, expect, it } from "vitest";
import { productCountries } from "./served-countries";

describe("productCountries", () => {
  it("gives a locale no page for the country its product pages already name", () => {
    // "Acheter X en France" is the French product page itself; a France page in
    // French would be a second page competing for the same search.
    const french = productCountries("fr").map((country) => country.slug);

    expect(french).toEqual(["belgium", "luxembourg"]);
    expect(productCountries("nl").map((country) => country.slug)).toEqual(["belgium"]);
    expect(productCountries("es")).toEqual([]);
  });

  it("serves in English the countries whose language the store does not have", () => {
    expect(productCountries("en").map((country) => country.slug)).toEqual(["germany", "italy", "portugal"]);
  });
});
