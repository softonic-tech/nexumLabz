import { describe, expect, it } from "vitest";

import { LOCALIZED_PAGES, localizedPageAlternates, type LocalizedPage } from "./localized-pages";

describe("localizedPageAlternates", () => {
  it("points every locale at its own address, x-default at the English one", () => {
    expect(localizedPageAlternates("legit")).toEqual({
      en: "http://localhost:3100/is-nexumlabs-legit",
      es: "http://localhost:3100/es/es-nexumlabs-fiable",
      fr: "http://localhost:3100/fr/est-nexumlabs-fiable",
      nl: "http://localhost:3100/nl/is-nexumlabs-betrouwbaar",
      "x-default": "http://localhost:3100/is-nexumlabs-legit",
    });
  });
});

describe("LOCALIZED_PAGES", () => {
  it("never gives two pages, or two locales, the same address", () => {
    const paths = (Object.keys(LOCALIZED_PAGES) as LocalizedPage[]).flatMap((page) =>
      Object.values(LOCALIZED_PAGES[page]),
    );
    expect(new Set(paths).size).toBe(paths.length);
  });
});
