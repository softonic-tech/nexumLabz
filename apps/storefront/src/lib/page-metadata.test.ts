import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fitDescription, pageMetadata } from "@/lib/page-metadata";

beforeEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = "https://shop.test";
});

afterEach(() => {
  delete process.env.NEXT_PUBLIC_SITE_URL;
});

describe("pageMetadata", () => {
  it("declares the page's own canonical and every translation of it", () => {
    const metadata = pageMetadata({ locale: "fr", path: "/faq", title: "FAQ" });

    expect(metadata.alternates).toEqual({
      canonical: "https://shop.test/fr/faq",
      languages: {
        es: "https://shop.test/es/faq",
        en: "https://shop.test/faq",
        fr: "https://shop.test/fr/faq",
        nl: "https://shop.test/nl/faq",
        "x-default": "https://shop.test/faq",
      },
    });
  });

  it("names a prefixed home without the trailing slash that only redirects", () => {
    const metadata = pageMetadata({ locale: "es", path: "/", title: "Home" });

    expect(metadata.alternates?.canonical).toBe("https://shop.test/es");
    expect(pageMetadata({ locale: "en", path: "/", title: "Home" }).alternates?.canonical).toBe(
      "https://shop.test/",
    );
  });

  it("carries a complete share card, because Next does not merge the layout's into it", () => {
    const metadata = pageMetadata({ locale: "fr", path: "/faq", title: "FAQ", description: "Réponses" });

    expect(metadata.openGraph).toMatchObject({
      siteName: "Nexum Labs",
      locale: "fr_FR",
      url: "https://shop.test/fr/faq",
      title: "FAQ",
      description: "Réponses",
    });
    expect(metadata.openGraph?.images).toHaveLength(1);
  });

  it("falls back to the default locale for a segment that is not served", () => {
    expect(pageMetadata({ locale: "de", path: "/faq", title: "FAQ" }).alternates?.canonical).toBe(
      "https://shop.test/faq",
    );
  });
});

describe("fitDescription", () => {
  it("leaves a description that fits a search result untouched", () => {
    expect(fitDescription("Short and complete.")).toBe("Short and complete.");
  });

  it("cuts a long one at a whole word rather than leaving the cut to the search engine", () => {
    const long = `${"word ".repeat(40)}end`;
    const fitted = fitDescription(long);

    expect(fitted.length).toBeLessThanOrEqual(160);
    expect(fitted.endsWith("word…")).toBe(true);
  });
});
