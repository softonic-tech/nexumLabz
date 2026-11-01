import { afterEach, describe, expect, it } from "vitest";
import { absoluteUrl, localeAlternates, siteOrigin } from "@/lib/site";
import { accountUrl, ordersUrl } from "@/lib/account";
import { DESTINATION_COUNTRIES, countryOptions } from "@/lib/countries";

/**
 * The three small configuration modules that replaced WordPress-era constants.
 *
 * Each one exists because the old code answered the same question with a
 * hardcoded production hostname, which fails by looking like it works.
 */

afterEach(() => {
  delete process.env.NEXT_PUBLIC_SITE_URL;
  delete process.env.NEXT_PUBLIC_ACCOUNT_URL;
});

describe("siteOrigin / absoluteUrl", () => {
  it("strips a trailing slash so a path never doubles it", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://shop.test/";
    expect(siteOrigin()).toBe("https://shop.test");
    expect(absoluteUrl("en", "/products")).toBe("https://shop.test/products");
  });

  it("follows the `as-needed` prefix rule: en is unprefixed, es is not", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://shop.test";
    expect(absoluteUrl("en", "/products/creatine")).toBe(
      "https://shop.test/products/creatine",
    );
    expect(absoluteUrl("es", "/products/creatine")).toBe(
      "https://shop.test/es/products/creatine",
    );
  });

  it("emits an alternate for every storefront locale", () => {
    // A bilingual store that does not declare these gets its two languages
    // treated as duplicate content, and the one indexed is not necessarily the
    // one a visitor reads.
    process.env.NEXT_PUBLIC_SITE_URL = "https://shop.test";
    expect(localeAlternates("/faq")).toEqual({
      es: "https://shop.test/es/faq",
      en: "https://shop.test/faq",
      fr: "https://shop.test/fr/faq",
      nl: "https://shop.test/nl/faq",
      "x-default": "https://shop.test/faq",
    });
  });

  it("emits x-default only when the default-language page exists", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://shop.test";
    expect(localeAlternates("/blog/solo-espanol", ["es"])).toEqual({
      es: "https://shop.test/es/blog/solo-espanol",
    });
  });
});

describe("account links", () => {
  it("returns null when no dashboard origin is configured", () => {
    // The predecessor defaulted to a hardcoded WordPress hostname, so a
    // misconfigured environment silently sent customers somewhere else entirely.
    expect(accountUrl()).toBeNull();
    expect(ordersUrl()).toBeNull();
  });

  it("treats an EMPTY variable as unset, not as an origin", () => {
    process.env.NEXT_PUBLIC_ACCOUNT_URL = "   ";
    expect(accountUrl()).toBeNull();
  });

  it("builds account paths against the configured origin", () => {
    process.env.NEXT_PUBLIC_ACCOUNT_URL = "https://account.test/";
    // The paths mirror apps/dashboard/src/app/[locale]/(customer)/: a route
    // GROUP adds no URL segment, so the overview is the origin root.
    expect(accountUrl()).toBe("https://account.test/");
    expect(ordersUrl()).toBe("https://account.test/orders");
  });
});

describe("countryOptions", () => {
  it("covers every seeded shipping destination", () => {
    // The seeded zones are ES plus PT/FR/DE/IT/NL/BE/IE; a country missing from
    // the dropdown is a country nobody can buy from, however the API is priced.
    for (const code of ["ES", "PT", "FR", "DE", "IT", "NL", "BE", "IE"]) {
      expect(DESTINATION_COUNTRIES).toContain(code);
    }
  });

  it("names countries in the ACTIVE locale rather than from a hand-kept table", () => {
    const spanish = countryOptions("es");
    const english = countryOptions("en");
    expect(spanish.find((c) => c.code === "ES")?.name).toBe("España");
    expect(english.find((c) => c.code === "ES")?.name).toBe("Spain");
  });

  it("sorts with that locale's collation, not with a raw code sort", () => {
    // "España" sorted under English collation lands in the wrong place, and a
    // shopper scanning for their country gives up.
    const names = countryOptions("es").map((c) => c.name);
    expect([...names].sort((a, b) => a.localeCompare(b, "es"))).toEqual(names);
  });
});
