import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { PublicProductVariant } from "@nexum/contracts";
import { ProductPurchasePanel } from "@/components/product-purchase-panel";
import { SelectedVariantProvider } from "@/components/selected-variant";
import { buildProduct, buildVariant } from "@/test/catalog-fixtures";
import esMessages from "../../messages/es.json";

/**
 * The variant picker.
 *
 * WHY THIS COMPONENT HAS A SUITE OF ITS OWN. Before it existed the detail page
 * sold the first purchasable variant and offered no way to reach the others, so
 * a three-size product had two SKUs no customer could ever buy — inventory that
 * was silently unsellable, with nothing failing anywhere.
 */

vi.mock("@/components/add-to-cart", () => ({
  AddToCart: ({ variantId, disabled }: { variantId: string; disabled?: boolean }) => (
    <button type="button" data-testid="add-to-cart" data-variant-id={variantId} disabled={disabled}>
      add
    </button>
  ),
}));

function variants(...specs: Parameters<typeof buildVariant>[0][]): readonly PublicProductVariant[] {
  return buildProduct({ variants: specs.map((spec) => buildVariant(spec)) }).variants;
}

/**
 * The selection moved up to `SelectedVariantProvider` when the hero image
 * started following it — the picture and the price must name the same SKU — so
 * the panel is now mounted inside it, exactly as the detail page mounts it.
 */
function renderPanel(list: readonly PublicProductVariant[]) {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <SelectedVariantProvider variants={list}>
        <ProductPurchasePanel locale="es" />
      </SelectedVariantProvider>
    </NextIntlClientProvider>,
  );
}

const TEN_MG = {
  id: "11111111-1111-4111-8111-111111111111",
  sku: "NX-10",
  name: { es: "10 mg", en: "10 mg" },
  priceGross: 3450,
  available: 5,
} as const;

const TWENTY_MG = {
  id: "22222222-2222-4222-8222-222222222222",
  sku: "NX-20",
  name: { es: "20 mg", en: "20 mg" },
  priceGross: 5900,
  available: 3,
} as const;

describe("ProductPurchasePanel", () => {
  it("renders no picker for a single-variant product", () => {
    // `variant.name === null` is the contract saying there is nothing to choose
    // between; one radio labelled with the product's own name is worse than none.
    renderPanel(variants({ name: null }));
    expect(screen.queryByRole("button", { name: "10 mg" })).not.toBeInTheDocument();
    expect(screen.getByTestId("add-to-cart")).toBeInTheDocument();
  });

  it("offers EVERY active variant, and switching one changes the price and the cart target", async () => {
    const list = variants(TEN_MG, TWENTY_MG);
    renderPanel(list);

    expect(screen.getByText(/34,50/)).toBeInTheDocument();
    expect(screen.getByTestId("add-to-cart")).toHaveAttribute("data-variant-id", TEN_MG.id);

    await userEvent.click(screen.getByRole("button", { name: "20 mg" }));

    expect(screen.getByText(/59,00/)).toBeInTheDocument();
    expect(screen.getByTestId("add-to-cart")).toHaveAttribute("data-variant-id", TWENTY_MG.id);
  });

  it("defaults to a variant that can actually be bought", async () => {
    // Landing on a page whose cheapest SKU is sold out must not present a dead
    // button; the default selection skips to the first buyable one.
    const list = variants(
      { ...TEN_MG, available: 0 },
      TWENTY_MG,
    );
    renderPanel(list);

    expect(screen.getByTestId("add-to-cart")).toHaveAttribute("data-variant-id", TWENTY_MG.id);
  });

  it("disables an unbuyable variant's option instead of hiding it", async () => {
    // Hiding it makes the range look smaller than it is; disabling it says
    // "this exists, just not today".
    renderPanel(variants(TEN_MG, { ...TWENTY_MG, available: 0 }));
    expect(screen.getByRole("button", { name: "20 mg" })).toBeDisabled();
  });

  it("marks the selected option with aria-pressed so it is audible, not just visible", async () => {
    renderPanel(variants(TEN_MG, TWENTY_MG));
    expect(screen.getByRole("button", { name: "10 mg" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "20 mg" })).toHaveAttribute("aria-pressed", "false");
  });

  it("distinguishes sold out from backorder — they are not the same answer", () => {
    renderPanel(variants({ name: null, available: 0, allowBackorder: false }));
    expect(screen.getByText(/Agotado/)).toBeInTheDocument();
  });

  it("says 'on backorder' when the API says stock can still be promised", () => {
    renderPanel(variants({ name: null, available: 0, allowBackorder: true }));
    expect(screen.getByText(/Bajo pedido/)).toBeInTheDocument();
    expect(screen.getByTestId("add-to-cart")).not.toBeDisabled();
  });

  it("blocks the buy button when nothing about the variant is purchasable", () => {
    renderPanel(variants({ name: null, available: 0, allowBackorder: false }));
    expect(screen.getByTestId("add-to-cart")).toBeDisabled();
  });

  it("shows a compare-at price only when it is genuinely higher", () => {
    renderPanel(variants({ name: null, priceGross: 3450, compareAtGross: 4500 }));
    expect(screen.getByText(/45,00/)).toBeInTheDocument();
  });

  it("hides a compare-at price that is not actually a discount", () => {
    // A struck-through price equal to (or below) the price being charged is a
    // false saving claim, which EU consumer law treats as a representation.
    renderPanel(variants({ name: null, priceGross: 3450, compareAtGross: 3450 }));
    expect(screen.queryByText(/34,50/)).toBeInTheDocument();
    expect(screen.getAllByText(/34,50/)).toHaveLength(1);
  });

  it("renders nothing at all rather than throwing on an empty variant list", () => {
    // Unreachable under `variants.min(1)`, but a component that asserts is a
    // component that takes the whole page down when the contract slips.
    const { container } = renderPanel([]);
    expect(container).toBeEmptyDOMElement();
  });
});
