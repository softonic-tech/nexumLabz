import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { PublicProduct } from "@nexum/contracts";
import { ProductHeroImage } from "@/components/product-hero-image";
import { buildMedia, buildProduct, buildVariant, fixtureId } from "@/test/catalog-fixtures";

/**
 * The detail hero shows THE PRODUCT'S OWN image.
 *
 * IT USED TO FOLLOW THE SELECTED VARIANT, and this file used to pin that. The
 * reversal is deliberate: in practice "follow the selection" meant the hero was
 * whichever variant sorted first, so the photograph chosen as the product's
 * primary — the one the listing card shows — never appeared on the product's own
 * page. The listing and the detail page now agree about what a product looks
 * like, and the variant photographs are rendered beside their sizes in the
 * option picker, which is where "what does this size look like?" is asked.
 *
 * No provider wraps these renders any more, and that is the point: with nothing
 * stateful left this is a server component again.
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
  return render(<ProductHeroImage product={product} locale={locale} name="Nexum Pre" />);
}

describe("ProductHeroImage", () => {
  it("shows the product's own image even when the variant has one", () => {
    // THE REVERSAL, PINNED. This is the exact case that used to resolve the
    // other way, and the one that put a variant's photograph where the
    // product's belonged.
    renderHero(
      buildProduct({
        media: [GALLERY],
        variants: [buildVariant({ image: VIAL_10 })],
      }),
    );

    expect(screen.getByAltText("Bote de galería")).toBeInTheDocument();
    expect(screen.queryByAltText("Vial de 10 mg")).not.toBeInTheDocument();
  });

  it("shows the product's image when no variant has one either", () => {
    renderHero(buildProduct({ media: [GALLERY], variants: [buildVariant({ image: null })] }));

    expect(screen.getByAltText("Bote de galería")).toBeInTheDocument();
  });

  it("respects sortOrder, not array position", () => {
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

  it("renders the wordmark when the product has no image at all", () => {
    // A variant image no longer rescues this: if the product was never
    // photographed, the hero says so rather than borrowing a size's picture.
    renderHero(buildProduct({ media: [], variants: [buildVariant({ image: VIAL_10 })] }));

    expect(screen.getByText("NEXUM LABS")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("resolves the alt text in the ACTIVE locale", () => {
    renderHero(buildProduct({ media: [GALLERY], variants: [buildVariant({ image: null })] }), "en");

    expect(screen.getByAltText("Gallery tub")).toBeInTheDocument();
  });

  it("falls back to the product name when the image carries no alt", () => {
    // An empty alt on a hero is a screen reader announcing nothing at all where
    // the page's main subject is; the product's name is always available.
    renderHero(
      buildProduct({
        media: [buildMedia({ id: fixtureId(3), alt: {} })],
        variants: [buildVariant({ image: null })],
      }),
    );

    expect(screen.getByAltText("Nexum Pre")).toBeInTheDocument();
  });
});
