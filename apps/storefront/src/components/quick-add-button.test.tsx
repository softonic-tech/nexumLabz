import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { PublicProductVariant } from "@nexum/contracts";
import { QuickAddButton } from "@/components/quick-add-button";
import { buildProduct, buildVariant } from "@/test/catalog-fixtures";
import esMessages from "../../messages/es.json";

/**
 * Add-to-cart, straight from a listing card.
 *
 * THE WHOLE POINT: a single-variant product adds and goes straight to
 * checkout on one click ("express checkout"), and a multi-variant product
 * asks which one first — the same distinction `ProductPurchasePanel` makes on
 * the product page itself, just reached without leaving the grid.
 */
const { addMock, addPackMock } = vi.hoisted(() => ({
  addMock: vi.fn<(variantId: string, quantity?: number) => Promise<void>>(async () => {}),
  addPackMock: vi.fn<(packProductId: string, quantity?: number) => Promise<void>>(async () => {}),
}));
const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));

vi.mock("@/components/cart-provider", () => ({
  useCart: () => ({ add: addMock, addPack: addPackMock }),
  MAX_LINE_QUANTITY: 99,
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn() }),
}));

beforeEach(() => {
  addMock.mockClear();
  addMock.mockImplementation(async () => {});
  addPackMock.mockClear();
  addPackMock.mockImplementation(async () => {});
  pushMock.mockClear();
});

function variants(...specs: Parameters<typeof buildVariant>[0][]): readonly PublicProductVariant[] {
  return buildProduct({ variants: specs.map((spec) => buildVariant(spec)) }).variants;
}

function renderButton(
  list: readonly PublicProductVariant[],
  productOverrides: Parameters<typeof buildProduct>[0] = {},
) {
  const product = buildProduct({ variants: [...list], ...productOverrides });
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <QuickAddButton product={product} locale="es" />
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

describe("QuickAddButton — a PACK card", () => {
  const PACK_ID = "33333333-3333-4333-8333-333333333333";

  /**
   * A pack's own variant only holds the flat price. Added as an ordinary line
   * it skipped every component, their stock and the price split (spec
   * 2026-09-24 §11, cause 3) — so the card adds the PACK, by product id.
   */
  it("adds the pack through addPack, never its own variant as a line", async () => {
    const user = userEvent.setup();
    renderButton(variants({ id: TEN_MG.id, name: null, productId: PACK_ID }), {
      id: PACK_ID,
      kind: "PACK",
    });

    await user.click(screen.getByRole("button", { name: "Añadir al carrito" }));

    expect(addPackMock).toHaveBeenCalledWith(PACK_ID, 1);
    expect(addMock).not.toHaveBeenCalled();
    expect(pushMock).toHaveBeenCalledWith("/checkout");
  });

  it("renders nothing for a pack whose components are sold out", () => {
    const { container } = renderButton(
      variants({ name: null, productId: PACK_ID, available: 0 }),
      { id: PACK_ID, kind: "PACK" },
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("QuickAddButton", () => {
  it("renders no button at all when nothing is purchasable", () => {
    const { container } = renderButton(variants({ name: null, available: 0, allowBackorder: false }));
    expect(container).toBeEmptyDOMElement();
  });

  it("SINGLE-VARIANT: adds it and goes straight to checkout on one click, no picker shown", async () => {
    const user = userEvent.setup();
    renderButton(variants({ name: null }));

    await user.click(screen.getByRole("button", { name: "Añadir al carrito" }));

    expect(screen.queryByTestId("quick-add-variants")).not.toBeInTheDocument();
    expect(addMock).toHaveBeenCalledWith(expect.any(String), 1);
    expect(pushMock).toHaveBeenCalledWith("/checkout");
  });

  it("MULTI-VARIANT: opens a picker instead of adding immediately", async () => {
    const user = userEvent.setup();
    renderButton(variants(TEN_MG, TWENTY_MG));

    await user.click(screen.getByRole("button", { name: "Añadir al carrito" }));

    expect(addMock).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /10 mg/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /20 mg/ })).toBeInTheDocument();
  });

  it("MULTI-VARIANT: confirming the picker adds the SELECTED variant and redirects", async () => {
    const user = userEvent.setup();
    renderButton(variants(TEN_MG, TWENTY_MG));

    await user.click(screen.getByRole("button", { name: "Añadir al carrito" }));
    await user.click(screen.getByRole("button", { name: /20 mg/ }));
    await user.click(screen.getByTestId("quick-add-confirm"));

    expect(addMock).toHaveBeenCalledWith(TWENTY_MG.id, 1);
    expect(pushMock).toHaveBeenCalledWith("/checkout");
  });

  it("the quantity stepper changes what is added", async () => {
    const user = userEvent.setup();
    renderButton(variants(TEN_MG, TWENTY_MG));

    await user.click(screen.getByRole("button", { name: "Añadir al carrito" }));
    await user.click(screen.getByLabelText("Añadir una unidad"));
    await user.click(screen.getByLabelText("Añadir una unidad"));
    await user.click(screen.getByTestId("quick-add-confirm"));

    // Defaults to the first purchasable variant (10 mg) plus two "+" clicks.
    expect(addMock).toHaveBeenCalledWith(TEN_MG.id, 3);
  });

  it("defaults the picker's quantity to the selected variant's BEST-VALUE tier", async () => {
    const user = userEvent.setup();
    renderButton(
      variants({
        ...TEN_MG,
        priceTiers: [
          { minQuantity: 2, unitPriceGross: 3000 },
          { minQuantity: 5, unitPriceGross: 2500 },
        ],
      }),
    );

    await user.click(screen.getByRole("button", { name: "Añadir al carrito" }));

    expect(screen.getByTestId("quick-add-quantity")).toHaveTextContent("5");
  });

  it("pins the picker's quantity to the stack-discount tier on open, not the deepest one", async () => {
    const user = userEvent.setup();
    renderButton(
      variants({
        ...TEN_MG,
        priceTiers: [
          { minQuantity: 2, unitPriceGross: 3105 },
          { minQuantity: 3, unitPriceGross: 2933 },
          { minQuantity: 5, unitPriceGross: 2415 },
          { minQuantity: 10, unitPriceGross: 2070 },
        ],
      }),
      { stackDiscountEnabled: true },
    );

    await user.click(screen.getByRole("button", { name: "Añadir al carrito" }));

    expect(screen.getByTestId("quick-add-quantity")).toHaveTextContent("5");
  });

  it("re-pins the quantity to the stack-discount tier when switching variants", async () => {
    const user = userEvent.setup();
    renderButton(
      variants(TEN_MG, {
        ...TWENTY_MG,
        priceTiers: [
          { minQuantity: 2, unitPriceGross: 5310 },
          { minQuantity: 3, unitPriceGross: 5015 },
          { minQuantity: 5, unitPriceGross: 4130 },
          { minQuantity: 10, unitPriceGross: 3540 },
        ],
      }),
      { stackDiscountEnabled: true },
    );

    await user.click(screen.getByRole("button", { name: "Añadir al carrito" }));
    // 10 mg has none of its own tiers, so it opens on 1.
    expect(screen.getByTestId("quick-add-quantity")).toHaveTextContent("1");

    await user.click(screen.getByRole("button", { name: /20 mg/ }));
    expect(screen.getByTestId("quick-add-quantity")).toHaveTextContent("5");
  });

  it("closes the picker without adding anything when cancelled", async () => {
    const user = userEvent.setup();
    renderButton(variants(TEN_MG, TWENTY_MG));

    await user.click(screen.getByRole("button", { name: "Añadir al carrito" }));
    await user.click(screen.getByLabelText("Cerrar"));

    expect(screen.queryByTestId("quick-add-variants")).not.toBeInTheDocument();
    expect(addMock).not.toHaveBeenCalled();
  });

  it("defaults the picker's SELECTION to a variant that can actually be bought", async () => {
    // The first raw variant is sold out; `purchasable[0]` — what the initial
    // selection is seeded from — skips straight past it to the 20 mg one.
    const user = userEvent.setup();
    renderButton(variants({ ...TEN_MG, available: 0, allowBackorder: false }, TWENTY_MG));

    await user.click(screen.getByRole("button", { name: "Añadir al carrito" }));

    expect(screen.getByRole("button", { name: /10 mg/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /20 mg/ })).toHaveAttribute("aria-pressed", "true");
  });
});
