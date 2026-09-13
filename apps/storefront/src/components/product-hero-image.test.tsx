import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { PublicProduct, PublicProductVariant } from "@nexum/contracts";
import { ProductHeroImage } from "@/components/product-hero-image";
import { SelectedVariantProvider, useSelectedVariant } from "@/components/selected-variant";
import { buildMedia, buildProduct, buildVariant, fixtureId } from "@/test/catalog-fixtures";

/**
 * The detail hero: the product's own image until a variant is CHOSEN, then
 * that variant's own photo.
 *
 * THIS FILE USED TO PIN THE OPPOSITE — that the hero never follows the
 * selection. That was a deliberate reversal at the time (see
 * `product-hero-image.tsx`'s own doc comment), un-reversed once `hasChosen`
 * (added for the mandatory-selection fix) made it possible to gate the swap on
 * an actual choice rather than on whichever variant happened to preview first.
 *
 * Renders now need `SelectedVariantProvider`, since the component reads the
 * selection. `Picker` is a minimal consumer that can drive a choice, matching
 * `selected-variant.test.tsx`'s own `Probe` convention.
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

function Picker() {
  const { variants, select } = useSelectedVariant();
  return (
    <div>
      {variants.map((variant) => (
        <button key={variant.id} type="button" onClick={() => select(variant.id)}>
          {variant.sku}
        </button>
      ))}
    </div>
  );
}

function renderHero(
  product: PublicProduct,
  options: { readonly locale?: "es" | "en"; readonly withPicker?: boolean } = {},
) {
  const { locale = "es", withPicker = false } = options;
  return render(
    <SelectedVariantProvider variants={product.variants as readonly PublicProductVariant[]}>
      <ProductHeroImage product={product} locale={locale} name="Nexum Pre" />
      {withPicker ? <Picker /> : null}
    </SelectedVariantProvider>,
  );
}

describe("ProductHeroImage", () => {
  it("shows the product's own image before anything is chosen, even when a preview variant has one", () => {
    // A multi-variant product starts UNCHOSEN (item 1b) — the preview that
    // feeds the price/stock line must not also drive the hero, or picking
    // nothing would still swap the photo to whichever variant sorted first.
    renderHero(
      buildProduct({
        media: [GALLERY],
        variants: [buildVariant({ id: fixtureId(1), image: VIAL_10 }), buildVariant({ id: fixtureId(2) })],
      }),
    );

    expect(screen.getByAltText("Bote de galería")).toBeInTheDocument();
    expect(screen.queryByAltText("Vial de 10 mg")).not.toBeInTheDocument();
  });

  it("swaps to the chosen variant's own photo once the shopper picks one", async () => {
    const user = userEvent.setup();
    renderHero(
      buildProduct({
        media: [GALLERY],
        variants: [
          buildVariant({ id: fixtureId(1), sku: "NX-10", image: VIAL_10 }),
          buildVariant({ id: fixtureId(2), sku: "NX-20" }),
        ],
      }),
      { withPicker: true },
    );

    expect(screen.getByAltText("Bote de galería")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "NX-10" }));

    expect(screen.getByAltText("Vial de 10 mg")).toBeInTheDocument();
    expect(screen.queryByAltText("Bote de galería")).not.toBeInTheDocument();
  });

  it("falls back to the product's image once chosen if that variant has none", async () => {
    const user = userEvent.setup();
    renderHero(
      buildProduct({
        media: [GALLERY],
        variants: [buildVariant({ id: fixtureId(1), sku: "NX-10" })],
      }),
      { withPicker: true },
    );

    await user.click(screen.getByRole("button", { name: "NX-10" }));

    expect(screen.getByAltText("Bote de galería")).toBeInTheDocument();
  });

  it("shows a single-variant product's own photo immediately — it starts already chosen", () => {
    // A single-variant product has no real choice to make (item 1b), so
    // `hasChosen` is true from the first render and the hero should already
    // reflect it, with no click required.
    renderHero(buildProduct({ media: [GALLERY], variants: [buildVariant({ image: VIAL_10 })] }));

    expect(screen.getByAltText("Vial de 10 mg")).toBeInTheDocument();
  });

  it("respects sortOrder, not array position, for the product's own gallery", () => {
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

  it("renders the wordmark when nothing is chosen and the product has no image at all", () => {
    renderHero(
      buildProduct({
        media: [],
        variants: [buildVariant({ id: fixtureId(1), image: VIAL_10 }), buildVariant({ id: fixtureId(2) })],
      }),
    );

    expect(screen.getByText("NEXUM LABS")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("resolves the alt text in the ACTIVE locale", () => {
    renderHero(buildProduct({ media: [GALLERY], variants: [buildVariant({ image: null })] }), {
      locale: "en",
    });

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
