import { describe, expect, it } from "vitest";

import { buildProduct, buildVariant, fixtureId } from "@/test/catalog-fixtures";

import { dosageLabel, dosagePages, findDosagePage } from "./dosage";
import { slugify } from "./slugify";

describe("slugify", () => {
  it("lowercases, strips accents and joins words with dashes", () => {
    expect(slugify("10 mg")).toBe("10-mg");
    expect(slugify("RET15-001")).toBe("ret15-001");
    expect(slugify("  Ácido  hialurónico ")).toBe("acido-hialuronico");
    expect(slugify("—")).toBe("");
  });
});

describe("dosagePages", () => {
  const tenMg = buildVariant({ id: fixtureId(1), sku: "RET-10", name: { es: "10 mg", en: "10 mg" }, priceGross: 5000 });
  const twentyMg = buildVariant({ id: fixtureId(2), sku: "RET-20", name: { es: "20 mg" }, priceGross: 9000 });

  it("gives every active dosage its own address, the same in every locale", () => {
    const product = buildProduct({ variants: [tenMg, twentyMg] });
    expect(dosagePages(product).map((page) => page.slug)).toEqual(["10-mg", "20-mg"]);
    expect(findDosagePage(product, "20-mg")?.variant.sku).toBe("RET-20");
  });

  it("gives a single-dosage product none, so no page repeats the product page", () => {
    expect(dosagePages(buildProduct({ variants: [tenMg] }))).toEqual([]);
  });

  it("gives none when a variant has no label, since there is no dose to name", () => {
    const unnamed = buildVariant({ id: fixtureId(6), sku: "RET-X", name: null, priceGross: 7000 });
    expect(dosagePages(buildProduct({ variants: [tenMg, unnamed] }))).toEqual([]);
  });

  it("keeps a sold-out dosage's address, and drops an inactive one", () => {
    const soldOut = buildVariant({
      id: fixtureId(3),
      sku: "RET-30",
      name: { es: "30 mg" },
      available: 0,
      priceGross: 12000,
    });
    const retired = buildVariant({
      id: fixtureId(4),
      sku: "RET-40",
      name: { es: "40 mg" },
      isActive: false,
      priceGross: 15000,
    });
    const slugs = dosagePages(buildProduct({ variants: [tenMg, soldOut, retired] })).map((page) => page.slug);
    expect(slugs).toEqual(["10-mg", "30-mg"]);
  });

  it("falls back to the SKU when two labels would share an address", () => {
    const clash = buildVariant({ id: fixtureId(5), sku: "RET-10B", name: { es: "10 mg" }, priceGross: 6000 });
    const slugs = dosagePages(buildProduct({ variants: [tenMg, clash] })).map((page) => page.slug);
    expect(slugs).toEqual(["10-mg", "ret-10b"]);
  });

  it("labels a dosage in the locale, then in the content source language", () => {
    const [page] = dosagePages(buildProduct({ variants: [tenMg, twentyMg] }));
    expect(page === undefined ? null : dosageLabel(page.variant, "en")).toBe("10 mg");
    const second = findDosagePage(buildProduct({ variants: [tenMg, twentyMg] }), "20-mg");
    expect(second === undefined ? null : dosageLabel(second.variant, "nl")).toBe("20 mg");
  });
});
