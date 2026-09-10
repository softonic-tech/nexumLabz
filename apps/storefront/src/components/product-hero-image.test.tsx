import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { PublicProduct } from "@nexum/contracts";
import { ProductHeroImage } from "@/components/product-hero-image";
import { SelectedVariantProvider } from "@/components/selected-variant";
import { buildMedia, buildProduct, buildVariant, fixtureId } from "@/test/catalog-fixtures";

/**
 * The detail hero follows the SELECTED variant.
 *
 * WHY THIS MATTERS ENOUGH TO TEST. A variant is the sellable unit and it may
 * carry its own photograph; showing the gallery's first image next to a 20 mg
 * price is a picture of a different product than the one being bought. The
 * fallback matters just as much in the other direction: most variants are never
 * photographed, and a blank hero would be the common case rather than the rare
 * one.
 */

const GALLERY = buildMedia({
  id: fixtureId(3),
  url: "https://media.test/gallery.jpg",
  alt: { es: "Bote de galería", en: "Gallery tub" },
});

const VIAL_10 = buildMedia({
  id: fixtureId(4),
  url: "https://media.test/vial-10.jpg",
  alt: { es: "Vial de 10 mg", en: "10 mg vial" },
});

function renderHero(product: PublicProduct, locale: "es" | "en" = "es") {
  return render(
    <SelectedVariantProvider variants={product.variants}>
      <ProductHeroImage product={product} locale={locale} name="Nexum Pre" />
    </SelectedVariantProvider>,
  );
}

describe("ProductHeroImage", () => {
  it("shows the SELECTED variant's own image rather than the gallery's first", () => {
    renderHero(
      buildProduct({
        media: [GALLERY],
        variants: [buildVariant({ image: VIAL_10 })],
      }),
    );

    expect(screen.getByAltText("Vial de 10 mg")).toBeInTheDocument();
    expect(screen.queryByAltText("Bote de galería")).not.toBeInTheDocument();
  });

  it("falls back to the product's primary image when the variant has none", () => {
    // The normal case: an admin has photographed the product but not each size.
    renderHero(buildProduct({ media: [GALLERY], variants: [buildVariant({ image: null })] }));

    expect(screen.getByAltText("Bote de galería")).toBeInTheDocument();
  });

  it("respects sortOrder when falling back, not array position", () => {
    renderHero(
      buildProduct({
        media: [
          buildMedia({ id: fixtureId(3), url: "https://media.test/b.jpg", alt: { es: "Segunda" }, sortOrder: 5 }),
          buildMedia({ id: fixtureId(4), url: "https://media.test/a.jpg", alt: { es: "Primera" }, sortOrder: 1 }),
        ],
        variants: [buildVariant({ image: null })],
      }),
    );

    expect(screen.getByAltText("Primera")).toBeInTheDocument();
  });

  it("renders the wordmark when neither the variant nor the product has an image", () => {
    renderHero(buildProduct({ media: [], variants: [buildVariant({ image: null })] }));

    expect(screen.getByText("NEXUM LABS")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("resolves the variant image's alt text in the ACTIVE locale", () => {
    renderHero(buildProduct({ media: [GALLERY], variants: [buildVariant({ image: VIAL_10 })] }), "en");

    expect(screen.getByAltText("10 mg vial")).toBeInTheDocument();
  });

  it("falls back to the product name when the variant image carries no alt", () => {
    // An empty alt on a hero is a screen reader announcing nothing at all where
    // the page's main subject is; the product's name is always available.
    renderHero(
      buildProduct({
        media: [],
        variants: [buildVariant({ image: buildMedia({ id: fixtureId(4), alt: {} }) })],
      }),
    );

    expect(screen.getByAltText("Nexum Pre")).toBeInTheDocument();
  });

  it("leads with the image of a variant a shopper can actually buy", () => {
    // The default selection skips a sold-out first row, so the hero must not
    // lead with the photograph of a size nobody can order.
    const soldOut = buildVariant({
      id: fixtureId(1),
      sku: "NX-10",
      available: 0,
      image: buildMedia({ id: fixtureId(3), alt: { es: "Agotado" } }),
    });
    const stocked = buildVariant({
      id: fixtureId(2),
      sku: "NX-20",
      available: 4,
      image: buildMedia({ id: fixtureId(4), alt: { es: "Disponible" } }),
    });

    renderHero(buildProduct({ media: [], variants: [soldOut, stocked] }));

    expect(screen.getByAltText("Disponible")).toBeInTheDocument();
  });
});
