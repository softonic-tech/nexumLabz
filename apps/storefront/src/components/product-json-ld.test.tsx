import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProductJsonLd } from "@/components/product-json-ld";
import { buildCategory, buildMedia, buildProduct, buildVariant } from "@/test/catalog-fixtures";

/**
 * Structured data is the thing WordPress used to emit that nothing replaced.
 * These tests protect the two ways it can be actively harmful rather than merely
 * absent: publishing a price a parser reads wrongly, and advertising an offer
 * the store cannot fulfil.
 */

function parseLd(container: HTMLElement): unknown {
  const script = container.querySelector('script[type="application/ld+json"]');
  if (script === null) return null;
  return JSON.parse(script.textContent ?? "null");
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = "https://shop.test";
});

afterEach(() => {
  delete process.env.NEXT_PUBLIC_SITE_URL;
});

describe("ProductJsonLd", () => {
  it("emits a MACHINE-readable price, never a localized one", () => {
    // `formatMoney(3450, "EUR", "es")` is "34,50 €" — a currency symbol and a
    // decimal COMMA a parser reads as a thousands separator. Publishing that is
    // a hundred-fold price error in a feed we do not control the rendering of.
    const product = buildProduct({ variants: [buildVariant({ priceGross: 3450 })] });
    const { container } = render(<ProductJsonLd product={product} locale="es" />);

    expect(parseLd(container)).toMatchObject({
      "@type": "Product",
      offers: { "@type": "Offer", price: "34.50", priceCurrency: "EUR" },
    });
  });

  it("publishes each active offer when variants have no dedicated page", () => {
    const product = buildProduct({
      variants: [
        buildVariant({ id: "11111111-1111-4111-8111-111111111111", sku: "A", priceGross: 3450 }),
        buildVariant({ id: "22222222-2222-4222-8222-222222222222", sku: "B", priceGross: 5900 }),
      ],
    });
    const { container } = render(<ProductJsonLd product={product} locale="es" />);

    expect(parseLd(container)).toMatchObject({
      offers: [{ sku: "A", price: "34.50" }, { sku: "B", price: "59.00" }],
    });
  });

  it("declares VAT as already included, which a crawler cannot infer", () => {
    const product = buildProduct({});
    const { container } = render(<ProductJsonLd product={product} locale="es" />);
    const payload = parseLd(container);

    expect(payload).toMatchObject({
      offers: { priceSpecification: { valueAddedTaxIncluded: true } },
    });
  });

  it("maps availability honestly, including backorder", () => {
    const soldOut = buildProduct({ variants: [buildVariant({ available: 0 })] });
    expect(parseLd(render(<ProductJsonLd product={soldOut} locale="es" />).container)).toMatchObject({
      offers: { availability: "https://schema.org/OutOfStock" },
    });

    const backorder = buildProduct({
      variants: [buildVariant({ available: 0, allowBackorder: true })],
    });
    expect(
      parseLd(render(<ProductJsonLd product={backorder} locale="es" />).container),
    ).toMatchObject({
      offers: { availability: "https://schema.org/BackOrder" },
    });
  });

  it("publishes NOTHING when there is no variant a customer could buy", () => {
    // Rich results advertising a price that does not exist are worse than no
    // rich results at all.
    const product = buildProduct({ variants: [buildVariant({ isActive: false })] });
    const { container } = render(<ProductJsonLd product={product} locale="es" />);
    expect(parseLd(container)).toBeNull();
  });

  it("uses the LOCALE-CORRECT absolute URL — /es is prefixed, English (the default) is not", () => {
    const product = buildProduct({ slug: "creatine" });

    expect(parseLd(render(<ProductJsonLd product={product} locale="en" />).container)).toMatchObject(
      { url: "https://shop.test/products/creatine" },
    );
    expect(parseLd(render(<ProductJsonLd product={product} locale="es" />).container)).toMatchObject(
      { url: "https://shop.test/es/products/creatine" },
    );
  });

  it("escapes '<' so a description cannot close the script tag", () => {
    // The classic JSON-LD injection: a product description containing
    // `</script><img onerror=…>` would otherwise terminate the block.
    const product = buildProduct({
      translations: [
        {
          locale: "es",
          name: "Creatina",
          shortDescription: "</script><img src=x onerror=alert(1)>",
        },
      ],
    });
    const { container } = render(<ProductJsonLd product={product} locale="es" />);
    const raw = container.querySelector('script[type="application/ld+json"]')?.textContent ?? "";

    expect(raw).not.toContain("</script>");
    expect(raw).toContain("\\u003c");
    // Still valid JSON, and the description survives intact once parsed.
    expect(parseLd(container)).toMatchObject({
      description: "</script><img src=x onerror=alert(1)>",
    });
  });

  it("publishes a product sold in several doses as a ProductGroup, one variant per dose", () => {
    const product = buildProduct({
      slug: "reta",
      translations: [{ locale: "en", name: "Retatrutide", shortDescription: "Laboratory reference." }],
      variants: [
        buildVariant({ id: "11111111-1111-4111-8111-111111111111", sku: "RT10", name: { es: "10 mg" }, priceGross: 5000 }),
        buildVariant({ id: "22222222-2222-4222-8222-222222222222", sku: "RT20", name: { es: "20 mg" }, priceGross: 9000, available: 0 }),
      ],
    });
    const payload = parseLd(render(<ProductJsonLd product={product} locale="en" />).container);

    expect(payload).toMatchObject({
      "@type": "ProductGroup",
      productGroupID: "reta",
      variesBy: ["https://schema.org/size"],
      url: "https://shop.test/products/reta",
      hasVariant: [
        {
          "@type": "Product",
          sku: "RT10",
          size: "10 mg",
          description: "Retatrutide · 10 mg. Laboratory reference.",
          url: "https://shop.test/products/reta/10-mg",
          offers: { price: "50.00", url: "https://shop.test/products/reta/10-mg", availability: "https://schema.org/InStock" },
        },
        {
          sku: "RT20",
          size: "20 mg",
          offers: { price: "90.00", availability: "https://schema.org/OutOfStock" },
        },
      ],
    });
    expect(payload).not.toHaveProperty("offers");
    const format = parseLd(render(<ProductJsonLd product={product} locale="en" dosageSlug="20-mg" />).container);
    expect(format).toMatchObject({
      hasVariant: [
        { url: "https://shop.test/products/reta/10-mg" },
        { sku: "RT20", offers: { price: "90.00", availability: "https://schema.org/OutOfStock" } },
      ],
    });
    expect(JSON.stringify(format)).not.toContain("RT10");
  });

  it("carries images and categories when the product has them", () => {
    const product = buildProduct({
      media: [buildMedia({ url: "https://media.test/nexum-media/a.jpg" })],
      categories: [buildCategory({ slug: "recovery", name: { es: "Recuperación" } })],
    });
    const { container } = render(<ProductJsonLd product={product} locale="es" />);

    expect(parseLd(container)).toMatchObject({
      image: ["https://media.test/nexum-media/a.jpg"],
      category: ["Recuperación"],
    });
  });
});
