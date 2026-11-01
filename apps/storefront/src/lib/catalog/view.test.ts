import { describe, expect, it } from "vitest";
import {
  blogLocales,
  blogTranslation,
  formatPostDate,
  categoryName,
  isPurchasable,
  mediaAlt,
  pickLocaleText,
  pickTranslation,
  primaryMedia,
  primaryVariant,
  productName,
  productPrice,
  productRef,
  purchasableVariants,
  variantLabel,
  variantMedia,
  formatPurity,
} from "@/lib/catalog/view";
import {
  buildCategory,
  buildMedia,
  buildProduct,
  buildVariant,
  firstVariant,
} from "@/test/catalog-fixtures";

/**
 * These helpers are the ONE place the storefront decides what "the name", "the
 * price" and "the image" of a product are. Three pages had grown their own
 * near-identical copies before this module existed; what these tests protect is
 * that the fallback chain is identical everywhere, because a card and a detail
 * page that disagree about which variant is "the" price is a store that quotes
 * one number and charges another.
 */

describe("pickLocaleText", () => {
  it("prefers the active locale", () => {
    expect(pickLocaleText({ es: "Recuperación", en: "Recovery" }, "en")).toBe("Recovery");
  });

  it("falls back to Spanish, the content source locale, not to the first key", () => {
    // A product with Spanish-only copy must still render in English. Falling
    // back to "whatever key came first" would be non-deterministic across
    // payloads that serialise their records in a different order.
    expect(pickLocaleText({ es: "Recuperación" }, "en")).toBe("Recuperación");
  });

  it("returns null rather than an empty string when nothing matches", () => {
    // Null forces the caller to name a fallback it can actually justify (a slug,
    // an SKU); "" renders as a silently blank label.
    expect(pickLocaleText({}, "es")).toBeNull();
  });
});

describe("pickTranslation / productName", () => {
  const product = buildProduct({
    slug: "creatine",
    translations: [
      { locale: "es", name: "Creatina" },
      { locale: "en", name: "Creatine" },
    ],
  });

  it("resolves the active locale's row", () => {
    expect(pickTranslation(product, "en")?.name).toBe("Creatine");
  });

  it("falls back to the default locale when a translation is missing", () => {
    const spanishOnly = buildProduct({
      slug: "solo",
      translations: [{ locale: "es", name: "Solo español" }],
    });
    expect(productName(spanishOnly, "en")).toBe("Solo español");
  });

  it("falls back to the SLUG when there is no usable translation at all", () => {
    // The contract requires `translations.min(1)`, so this is only reachable if
    // the API regressed — and a slug is a name a human can act on. An empty
    // <h1> is not.
    const noRows = { ...product, translations: [] };
    expect(productName(noRows, "es")).toBe("creatine");
  });
});

describe("primaryMedia / mediaAlt", () => {
  it("respects sortOrder rather than array position", () => {
    // An admin reordering a gallery must not depend on how the API serialised it.
    const product = buildProduct({
      media: [
        buildMedia({ id: "aaaaaaaa-1111-4111-8111-111111111111", url: "https://m.test/b.jpg", sortOrder: 5 }),
        buildMedia({ id: "bbbbbbbb-2222-4222-8222-222222222222", url: "https://m.test/a.jpg", sortOrder: 1 }),
      ],
    });
    expect(primaryMedia(product)?.url).toBe("https://m.test/a.jpg");
  });

  it("resolves alt text per locale and falls back to the supplied name", () => {
    const asset = buildMedia({ alt: { es: "Bote" } });
    expect(mediaAlt(asset, "es", "fallback")).toBe("Bote");
    expect(mediaAlt(asset, "en", "fallback")).toBe("Bote");
    expect(mediaAlt(buildMedia({ alt: {} }), "es", "fallback")).toBe("fallback");
    expect(mediaAlt(undefined, "es", "fallback")).toBe("fallback");
  });
});

describe("variantMedia", () => {
  const gallery = buildMedia({
    id: "aaaaaaaa-1111-4111-8111-111111111111",
    url: "https://m.test/gallery.jpg",
  });
  const vial = buildMedia({
    id: "bbbbbbbb-2222-4222-8222-222222222222",
    url: "https://m.test/vial.jpg",
  });

  it("prefers the variant's own image", () => {
    const product = buildProduct({
      media: [gallery],
      variants: [buildVariant({ image: vial })],
    });
    expect(variantMedia(product, product.variants.at(0))?.url).toBe("https://m.test/vial.jpg");
  });

  it("falls back to the product's primary image when the variant has none", () => {
    // The common case: the product is photographed, the individual sizes are not.
    const product = buildProduct({ media: [gallery], variants: [buildVariant({ image: null })] });
    expect(variantMedia(product, product.variants.at(0))?.url).toBe("https://m.test/gallery.jpg");
  });

  it("falls back when there is no variant at all", () => {
    const product = buildProduct({ media: [gallery] });
    expect(variantMedia(product, undefined)?.url).toBe("https://m.test/gallery.jpg");
  });

  it("returns undefined when neither has an image, so the caller can render a placeholder", () => {
    const product = buildProduct({ media: [], variants: [buildVariant({ image: null })] });
    expect(variantMedia(product, product.variants.at(0))).toBeUndefined();
  });
});

describe("categoryName", () => {
  it("falls back to the slug so a filter pill is never blank", () => {
    expect(categoryName(buildCategory({ slug: "glp", name: {} }), "es")).toBe("glp");
  });
});

describe("variant selection", () => {
  const soldOut = buildVariant({
    id: "11111111-1111-4111-8111-111111111111",
    sku: "A-SOLD-OUT",
    priceGross: 1000,
    available: 0,
  });
  const inStock = buildVariant({
    id: "22222222-2222-4222-8222-222222222222",
    sku: "B-IN-STOCK",
    priceGross: 2000,
    available: 4,
  });
  const backorder = buildVariant({
    id: "33333333-3333-4333-8333-333333333333",
    sku: "C-BACKORDER",
    priceGross: 3000,
    available: 0,
    allowBackorder: true,
  });
  const discontinued = buildVariant({
    id: "44444444-4444-4444-8444-444444444444",
    sku: "D-INACTIVE",
    priceGross: 500,
    available: 9,
    isActive: false,
  });

  it("treats a backorderable variant as purchasable", () => {
    // The difference between "sold out" and "ships in two weeks" is revenue.
    const product = buildProduct({ variants: [backorder] });
    expect(isPurchasable(firstVariant(product))).toBe(true);
  });

  it("never offers an inactive variant", () => {
    const product = buildProduct({ variants: [discontinued, inStock] });
    expect(purchasableVariants(product).map((v) => v.sku)).toEqual(["B-IN-STOCK"]);
  });

  it("orders variants cheapest-first with a stable tiebreak", () => {
    const product = buildProduct({ variants: [backorder, inStock, soldOut] });
    expect(purchasableVariants(product).map((v) => v.sku)).toEqual([
      "A-SOLD-OUT",
      "B-IN-STOCK",
      "C-BACKORDER",
    ]);
  });

  it("prefers a BUYABLE variant for the headline price", () => {
    const product = buildProduct({ variants: [soldOut, inStock] });
    expect(primaryVariant(product)?.sku).toBe("B-IN-STOCK");
  });

  it("still shows a price for a wholly sold-out product", () => {
    // Rendering a dash where a price belongs reads as "we do not sell this",
    // which is a different and more damaging claim than "out of stock".
    const product = buildProduct({ variants: [soldOut] });
    expect(primaryVariant(product)?.sku).toBe("A-SOLD-OUT");
    expect(productPrice(product, "es")).toMatch(/10,00/);
  });

  it("formats the price VAT-inclusive in the active locale", () => {
    // Five integer digits deliberately: es-ES sets `minimumGroupingDigits: 2`,
    // so a four-digit amount has NO thousands separator and would not exercise
    // the difference between the two locales at all.
    const product = buildProduct({ variants: [buildVariant({ priceGross: 1_234_567 })] });
    expect(productPrice(product, "es")).toMatch(/12\.345,67/);
    expect(productPrice(product, "en")).toMatch(/12,345\.67/);
  });

  it("reports null for a variant name that the contract says does not exist", () => {
    // `name: null` is the contract's way of saying "nothing to choose between".
    const product = buildProduct({ variants: [buildVariant({ name: null })] });
    expect(variantLabel(firstVariant(product), "es")).toBeNull();
  });

  it("labels a variant per locale, falling back to its SKU", () => {
    const labelled = buildProduct({
      variants: [buildVariant({ sku: "NX-10", name: { es: "10 mg" } })],
    });
    expect(variantLabel(firstVariant(labelled), "es")).toBe("10 mg");
    expect(variantLabel(firstVariant(labelled), "en")).toBe("10 mg");

    const unlabelled = buildProduct({
      variants: [buildVariant({ sku: "NX-20", name: {} })],
    });
    expect(variantLabel(firstVariant(unlabelled), "es")).toBe("NX-20");
  });

  it("uses the SKU as the catalogue REF, because ids are UUIDs now", () => {
    const product = buildProduct({ variants: [buildVariant({ sku: "NX-CRE-300" })] });
    expect(productRef(product)).toBe("NX-CRE-300");
  });
});

describe("blog helpers — D8c, no locale fallback", () => {
  const post = {
    translations: [
      { locale: "es" as const, title: "Hola" },
    ],
  };

  it("resolves a post's copy in EXACTLY the active locale", () => {
    expect(blogTranslation(post, "es")?.title).toBe("Hola");
  });

  it("returns undefined rather than falling back to Spanish", () => {
    expect(blogTranslation(post, "en")).toBeUndefined();
  });

  it("lists the locales a post exists in", () => {
    expect(blogLocales(post)).toEqual(["es"]);
  });

  it("formats the date in Madrid time, so the day never depends on the server's zone", () => {
    // 23:30 UTC on the 20th is 01:30 on the 21st in Madrid (CEST).
    expect(formatPostDate("2026-09-20T23:30:00.000Z", "es")).toBe("21 sept 2026");
    expect(formatPostDate("2026-09-20T23:30:00.000Z", "en")).toBe("21 Sept 2026");
  });
});

describe("formatPurity", () => {
  it("formats a measured purity with two decimals for the locale", () => {
    expect(formatPurity(99.74, "en")).toBe("99.74%");
    expect(formatPurity(99.7, "es")).toMatch(/^99,70\s%$/);
  });
});
