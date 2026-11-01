import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { ProductCard } from "@/components/product-card";
import { buildCategory, buildMedia, buildProduct, buildVariant } from "@/test/catalog-fixtures";
import esMessages from "../../messages/es.json";
import enMessages from "../../messages/en.json";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...p }: { href: string | { pathname: string }; children: React.ReactNode }) => (
    <a href={typeof href === "string" ? href : href.pathname} {...p}>{children}</a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

// The card now renders `QuickAddButton`, a client component that reads the
// cart — mocked the same way `product-purchase-panel.test.tsx` does, so this
// suite stays about the CARD's own display logic, not the cart's.
vi.mock("@/components/cart-provider", () => ({
  useCart: () => ({ add: vi.fn(async () => {}) }),
  MAX_LINE_QUANTITY: 99,
}));

const product = buildProduct({
  slug: "nexum-pre",
  translations: [
    { locale: "es", name: "Nexum Pre" },
    { locale: "en", name: "Nexum Pre Workout" },
  ],
  variants: [buildVariant({ sku: "NX-PRE-500", priceGross: 4999 })],
  categories: [buildCategory({ slug: "pre-entreno", name: { es: "Pre-entreno", en: "Pre-workout" } })],
  media: [buildMedia({ alt: { es: "Bote Nexum Pre", en: "Nexum Pre tub" } })],
});

/**
 * `QuickAddButton` reads `useTranslations`, so the tree needs a real message
 * provider — same reasoning as `product-purchase-panel.test.tsx`.
 */
function renderCard(product: Parameters<typeof ProductCard>[0]["product"], locale: "es" | "en" = "es") {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "es" ? esMessages : enMessages}>
      <ProductCard product={product} locale={locale} />
    </NextIntlClientProvider>,
  );
}

describe("ProductCard", () => {
  it("renders the price formatted for the active locale", () => {
    renderCard(product, "es");
    // es-ES: decimal comma, symbol trailing ("49,99 €"). Match the number part
    // only — the symbol spacing (nbsp) varies by ICU version.
    expect(screen.getByText(/49,99/)).toBeInTheDocument();
  });

  it("links to the product detail page", () => {
    renderCard(product, "es");
    expect(screen.getByRole("link")).toHaveAttribute("href", "/products/nexum-pre");
  });

  it("shows the category name and the variant SKU as the REF", () => {
    // The REF is the SKU now, not a zero-padded numeric id: ids became UUIDs
    // with the platform API and "REF 3f1a5f4e-…" is noise on a specimen label.
    renderCard(product, "es");
    expect(screen.getByText("Pre-entreno")).toBeInTheDocument();
    expect(screen.getByText("REF NX-PRE-500")).toBeInTheDocument();
  });

  it("resolves every user-facing string against the ACTIVE locale", () => {
    renderCard(product, "en");
    expect(screen.getByText("Nexum Pre Workout")).toBeInTheDocument();
    expect(screen.getByText("Pre-workout")).toBeInTheDocument();
    expect(screen.getByAltText("Nexum Pre tub")).toBeInTheDocument();
  });

  it("falls back to the default locale when a translation is missing", () => {
    // A product with Spanish-only copy must still render in English — a missing
    // translation is a content gap for an editor, not a blank heading.
    const spanishOnly = buildProduct({
      slug: "solo-es",
      translations: [{ locale: "es", name: "Solo en español" }],
    });
    renderCard(spanishOnly, "en");
    expect(screen.getByText("Solo en español")).toBeInTheDocument();
  });

  it("falls back to the product name when the image has no alt for this locale", () => {
    const noAlt = buildProduct({
      slug: "sin-alt",
      translations: [{ locale: "es", name: "Sin alt" }],
      media: [buildMedia({ alt: {} })],
    });
    renderCard(noAlt, "es");
    expect(screen.getByAltText("Sin alt")).toBeInTheDocument();
  });

  it("ignores a VARIANT image — a card in a grid has no selected variant", () => {
    // Only the detail hero follows a selection. A card speaks for the PRODUCT,
    // so it keeps showing the gallery's primary image; picking one variant's
    // photograph here would make a two-size product look like two products.
    const withVariantImage = buildProduct({
      slug: "con-variante",
      translations: [{ locale: "es", name: "Con variante" }],
      variants: [
        buildVariant({
          image: buildMedia({
            id: "e4f5a6b7-c8d9-4e0f-9a1b-3c4d5e6f7081",
            url: "https://media.test/vial.jpg",
            alt: { es: "Vial de 10 mg" },
          }),
        }),
      ],
      media: [buildMedia({ alt: { es: "Bote de galería" } })],
    });

    renderCard(withVariantImage, "es");

    expect(screen.getByAltText("Bote de galería")).toBeInTheDocument();
    expect(screen.queryByAltText("Vial de 10 mg")).not.toBeInTheDocument();
  });

  it("shows a verified badge on every card, in the active locale", () => {
    renderCard(product, "es");
    expect(screen.getByText("Verificado")).toBeInTheDocument();
  });

  it("shows the verified badge unconditionally — not gated on a COA", () => {
    // Matches the homepage best-sellers carousel's own shipped behaviour: the
    // client asked for it on every product, not only the ones with an
    // uploaded certificate of analysis.
    const noCoa = buildProduct({
      slug: "sin-coa",
      translations: [{ locale: "es", name: "Sin COA" }],
      variants: [buildVariant({ sku: "NX-NOCOA" })],
    });
    renderCard(noCoa, "es");
    expect(screen.getByText("Verificado")).toBeInTheDocument();
  });

  it("shows the 2- and 3-unit offers with their price each and saving (NX-18)", () => {
    renderCard(
      buildProduct({
        slug: "with-tiers",
        variants: [
          buildVariant({
            priceGross: 4999,
            priceTiers: [
              { minQuantity: 3, unitPriceGross: 4249 },
              { minQuantity: 2, unitPriceGross: 4499 },
            ],
          }),
        ],
      }),
      "es",
    );

    const box = screen.getByTestId("card-volume-offers");
    expect(box).toHaveTextContent("Compra más, ahorra más");
    const rows = Array.from(box.querySelectorAll("li")).map((row) =>
      (row.textContent ?? "").replace(/\s+/g, " "),
    );
    // Ascending whatever the stored order, priced from the stored tier rows —
    // the same figures the cart charges.
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatch(/2×.*44,99.*−10%/);
    expect(rows[1]).toMatch(/3×.*42,49.*−15%/);
  });

  it("shows no offers box for a flat-priced product", () => {
    renderCard(product, "es");
    expect(screen.queryByTestId("card-volume-offers")).not.toBeInTheDocument();
  });

  it("labels the quick-add trigger with visible text, not an icon-only button", () => {
    // It used to be an icon-only circle with only an aria-label; the client
    // asked for the label to actually be readable on the card.
    renderCard(product, "es");
    expect(screen.getByRole("button", { name: "Añadir al carrito" })).toBeInTheDocument();
  });
});
