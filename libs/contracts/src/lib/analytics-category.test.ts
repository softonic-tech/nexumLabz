import { describe, expect, it } from "vitest";

import { analyticsCategoryName } from "./catalog";

describe("analyticsCategoryName", () => {
  it("names a category in English whatever the visitor's language", () => {
    expect(analyticsCategoryName({ slug: "recuperacion", name: { es: "Recuperación", en: "Recovery" } })).toBe("Recovery");
  });

  it("falls back to Spanish, then any name, then the slug", () => {
    expect(analyticsCategoryName({ slug: "recuperacion", name: { es: "Recuperación", fr: "Récupération" } })).toBe("Recuperación");
    expect(analyticsCategoryName({ slug: "recuperacion", name: { fr: " Récupération " } })).toBe("Récupération");
    expect(analyticsCategoryName({ slug: "recuperacion", name: { en: "  " } })).toBe("recuperacion");
  });

  it("treats an unreadable stored name as no name", () => {
    expect(analyticsCategoryName({ slug: "packs", name: null })).toBe("packs");
    expect(analyticsCategoryName({ slug: "packs", name: { en: 42 } })).toBe("packs");
  });
});
