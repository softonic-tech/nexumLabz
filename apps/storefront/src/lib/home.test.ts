import { describe, expect, it } from "vitest";
import type { CategoryListItem } from "@nexum/contracts";

import { buildCategory, buildProduct, fixtureId } from "@/test/catalog-fixtures";
import { FEATURED_PRODUCTS_COUNT, selectFeaturedProducts, selectHomeCategories } from "./home";

function category(slug: string, productCount: number): CategoryListItem {
  return { ...buildCategory({ slug, name: { es: slug, en: slug } }), productCount };
}

function product(n: number, kind: "SIMPLE" | "PACK" = "SIMPLE") {
  return buildProduct({ id: fixtureId(100 + n), slug: `p-${String(n)}`, kind });
}

describe("selectFeaturedProducts", () => {
  it("keeps the order it was given — the admin's order — and caps at eight", () => {
    const products = Array.from({ length: 10 }, (_, i) => product(i));

    const featured = selectFeaturedProducts(products);

    expect(FEATURED_PRODUCTS_COUNT).toBe(8);
    expect(featured.map((product) => product.slug)).toEqual(
      products.slice(0, 8).map((product) => product.slug),
    );
  });

  it("never features a bundle", () => {
    const featured = selectFeaturedProducts([product(1), product(2, "PACK"), product(3)]);

    expect(featured.map((entry) => entry.slug)).toEqual(["p-1", "p-3"]);
  });
});

describe("selectHomeCategories", () => {
  it("drops the internal bundles category and empty categories, keeping the order", () => {
    const kept = selectHomeCategories([
      category("b", 2),
      category("bundles", 5),
      category("empty", 0),
      category("a", 1),
    ]);

    expect(kept.map((entry) => entry.slug)).toEqual(["b", "a"]);
  });
});
