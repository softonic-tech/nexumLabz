import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { PublicPackComponent, PublicProduct } from "@nexum/contracts";

import { ApiError } from "@/lib/api/http";
import { PackPurchasePanel } from "@/components/pack-purchase-panel";
import { buildProduct, buildVariant } from "@/test/catalog-fixtures";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";

/**
 * The pack buy column: no variant picker, ever — a pack has exactly one
 * (never-sold) variant, and "add pack to cart" always names the PRODUCT, never
 * that variant.
 */
const { addPackMock, addMock } = vi.hoisted(() => ({
  addPackMock: vi.fn<(packProductId: string, quantity?: number) => Promise<void>>(
    async () => {},
  ),
  addMock: vi.fn<(variantId: string, quantity?: number) => Promise<void>>(async () => {}),
}));

vi.mock("@/components/cart-provider", () => ({
  useCart: () => ({ addPack: addPackMock, add: addMock }),
  MAX_PACK_QUANTITY: 10,
}));

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn() }),
}));

beforeEach(() => {
  pushMock.mockClear();
  addPackMock.mockClear();
  addPackMock.mockImplementation(async () => {});
  addMock.mockClear();
  addMock.mockImplementation(async () => {});
});

const PACK_PRODUCT_ID = "33333333-3333-4333-8333-333333333333";
const PACK_VARIANT_ID = "44444444-4444-4444-8444-444444444444";

function renderPanel(
  productOverrides: Record<string, unknown> = {},
  addOns: readonly PublicProduct[] = [],
  components: readonly PublicPackComponent[] = [],
  locale: "es" | "en" = "es",
) {
  const product = buildProduct({
    id: PACK_PRODUCT_ID,
    kind: "PACK",
    variants: [buildVariant({ id: PACK_VARIANT_ID, productId: PACK_PRODUCT_ID, priceGross: 5499 })],
    packComponents: [
      {
        id: "10000000-0000-4000-8000-000000000001",
        slug: "creatina",
        sortOrder: 0,
        variantId: "20000000-0000-4000-8000-000000000001",
      },
      {
        id: "10000000-0000-4000-8000-000000000002",
        slug: "omega-3",
        sortOrder: 1,
        variantId: "20000000-0000-4000-8000-000000000002",
      },
      {
        id: "10000000-0000-4000-8000-000000000003",
        slug: "magnesio",
        sortOrder: 2,
        variantId: "20000000-0000-4000-8000-000000000003",
      },
    ],
    ...productOverrides,
  });
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "es" ? esMessages : enMessages}>
      <PackPurchasePanel locale={locale} product={product} addOns={addOns} components={components} />
    </NextIntlClientProvider>,
  );
}

async function addToCart(): Promise<void> {
  await userEvent.click(screen.getByTestId("add-pack-to-cart"));
}

describe("PackPurchasePanel", () => {
  it("shows the flat pack price, never a per-component figure", () => {
    renderPanel();
    expect(screen.getByTestId("selected-price")).toHaveTextContent("54,99");
  });

  it("adds the PACK's product id, never its own variant id", async () => {
    renderPanel();
    await addToCart();
    expect(addPackMock).toHaveBeenCalledWith(PACK_PRODUCT_ID, 1);
    expect(addPackMock).not.toHaveBeenCalledWith(PACK_VARIANT_ID, expect.anything());
  });

  it("goes straight to checkout once the pack is in the basket", async () => {
    renderPanel();
    await addToCart();
    expect(pushMock).toHaveBeenCalledWith("/checkout");
  });

  it("scales the quantity via the stepper, and sends the chosen amount", async () => {
    renderPanel();
    await userEvent.click(screen.getByRole("button", { name: "Añadir un pack" }));
    await userEvent.click(screen.getByRole("button", { name: "Añadir un pack" }));

    expect(screen.getByRole("spinbutton", { name: "Cantidad de packs" })).toHaveValue(3);
    await addToCart();
    expect(addPackMock).toHaveBeenCalledWith(PACK_PRODUCT_ID, 3);
  });

  it("clamps the stepper to the API's ceiling of 10 packs", async () => {
    renderPanel();
    const increase = screen.getByRole("button", { name: "Añadir un pack" });
    for (let i = 0; i < 15; i += 1) {
      await userEvent.click(increase);
    }
    expect(screen.getByRole("spinbutton", { name: "Cantidad de packs" })).toHaveValue(10);
  });

  it("never drops below 1", async () => {
    renderPanel();
    const decrease = screen.getByRole("button", { name: "Quitar un pack" });
    expect(decrease).toBeDisabled();
    await userEvent.click(decrease);
    expect(screen.getByRole("spinbutton", { name: "Cantidad de packs" })).toHaveValue(1);
  });

  it("shows the line total only once more than one pack is chosen", async () => {
    renderPanel();
    expect(screen.queryByTestId("line-total")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Añadir un pack" }));

    expect(screen.getByTestId("line-total")).toHaveTextContent("109,98");
  });

  it("translates a rejected add into the closed-code sentence, not raw English", async () => {
    addPackMock.mockRejectedValueOnce(
      new ApiError(409, {
        code: "CONFLICT",
        message: "pack missing a component",
        requestId: "req-1",
      }),
    );
    renderPanel();

    await addToCart();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Este producto ya no está disponible.");
    expect(alert).not.toHaveTextContent("component");
    expect(pushMock).not.toHaveBeenCalled();
  });
});

describe("PackPurchasePanel — availability", () => {
  /**
   * The API publishes a pack's stock on its variant as the COMPONENT-derived
   * figure (min over components of floor(available / quantity)). Zero means
   * the cart would refuse it, so the panel must not offer it (spec
   * 2026-09-24 §11, cause 2).
   */
  it("shows a sold-out state and disables the add button when the pack cannot be sold", async () => {
    renderPanel({
      variants: [
        buildVariant({ id: PACK_VARIANT_ID, productId: PACK_PRODUCT_ID, priceGross: 5499, available: 0 }),
      ],
    });

    const button = screen.getByTestId("add-pack-to-cart");
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent("Agotado");
    await userEvent.click(button);
    expect(addPackMock).not.toHaveBeenCalled();
  });

  it("stays buyable when the pack is backorderable", () => {
    renderPanel({
      variants: [
        buildVariant({
          id: PACK_VARIANT_ID,
          productId: PACK_PRODUCT_ID,
          priceGross: 5499,
          available: 0,
          allowBackorder: true,
        }),
      ],
    });

    expect(screen.getByTestId("add-pack-to-cart")).toBeEnabled();
  });

  it("the out-of-stock code from a component shortage says sold out, not 'no longer available'", async () => {
    addPackMock.mockRejectedValueOnce(
      new ApiError(409, {
        code: "OUT_OF_STOCK",
        message: "RETA: only 3 units are available",
        requestId: "req-2",
      }),
    );
    renderPanel();

    await addToCart();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Este producto se ha agotado. Vuelve a intentarlo más tarde.",
    );
  });
});

describe("PackPurchasePanel — naming the short component", () => {
  const RETA_PRODUCT_ID = "70000000-0000-4000-8000-000000000001";
  const RETA_VARIANT_ID = "70000000-0000-4000-8000-000000000002";

  function reta(): PublicPackComponent {
    return {
      product: buildProduct({
        id: RETA_PRODUCT_ID,
        slug: "reta",
        translations: [
          { locale: "es", name: "RETA (GLP-3)" },
          { locale: "en", name: "RETA (GLP-3) EN" },
        ],
        variants: [buildVariant({ id: RETA_VARIANT_ID, productId: RETA_PRODUCT_ID })],
      }),
      variantId: RETA_VARIANT_ID,
      quantity: 5,
      sortOrder: 0,
    };
  }

  function shortOf(variantId: string, availableQuantity: number): ApiError {
    return new ApiError(409, {
      code: "OUT_OF_STOCK",
      // English, written for a log — the panel must never show it.
      message: "RETA: only 3 units are available",
      requestId: "req-9",
      shortage: { variantId, availableQuantity },
    });
  }

  it("names the component and how many are left, in the shopper's language", async () => {
    addPackMock.mockRejectedValueOnce(shortOf(RETA_VARIANT_ID, 3));
    renderPanel({}, [], [reta()]);

    await addToCart();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("RETA (GLP-3): solo quedan 3 unidades");
    expect(alert).not.toHaveTextContent("only 3 units");
  });

  it("resolves the component name for the active locale", async () => {
    addPackMock.mockRejectedValueOnce(shortOf(RETA_VARIANT_ID, 1));
    renderPanel({}, [], [reta()], "en");

    await addToCart();

    expect(await screen.findByRole("alert")).toHaveTextContent("RETA (GLP-3) EN: only 1 unit left");
  });

  it("says the component is sold out when none are left", async () => {
    addPackMock.mockRejectedValueOnce(shortOf(RETA_VARIANT_ID, 0));
    renderPanel({}, [], [reta()]);

    await addToCart();

    expect(await screen.findByRole("alert")).toHaveTextContent("RETA (GLP-3): agotado");
  });

  it("falls back to the generic sold-out sentence for a variant it cannot name", async () => {
    addPackMock.mockRejectedValueOnce(shortOf("79999999-0000-4000-8000-000000000009", 3));
    renderPanel({}, [], [reta()]);

    await addToCart();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Este producto se ha agotado. Vuelve a intentarlo más tarde.",
    );
  });
});

describe("PackPurchasePanel — add-ons on a pack", () => {
  const WATER_ID = "55555555-5555-4555-8555-555555555555";
  const WATER_FREE_VARIANT_ID = "66666666-6666-4666-8666-666666666666";

  /** Bacteriostatic water whose 3 ml is free — same fixture shape used to prove this for an ordinary product. */
  function water(available = 6) {
    return buildProduct({
      id: WATER_ID,
      slug: "agua-bacteriostatica",
      listed: false,
      translations: [{ locale: "es", name: "Agua bacteriostática" }],
      variants: [
        buildVariant({
          id: WATER_FREE_VARIANT_ID,
          productId: WATER_ID,
          sku: "NX-BW-3",
          priceGross: 0,
          available,
        }),
      ],
    });
  }

  it("renders no add-ons section at all when the pack offers none — a pack is not obligated to have any", () => {
    renderPanel();

    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("a pack is an ordinary product with its own addOns edges — offers them exactly like a SIMPLE product does", () => {
    renderPanel(
      {
        addOns: [
          { id: WATER_ID, slug: "agua-bacteriostatica", sortOrder: 0, defaultVariantId: null },
        ],
      },
      [water()],
    );

    expect(screen.getByRole("checkbox", { name: /Agua bacteriostática/ })).toBeInTheDocument();
  });

  it("arrives already ticked when the pack pre-selects a default, same as ProductPurchasePanel", () => {
    renderPanel(
      {
        addOns: [
          {
            id: WATER_ID,
            slug: "agua-bacteriostatica",
            sortOrder: 0,
            defaultVariantId: WATER_FREE_VARIANT_ID,
          },
        ],
      },
      [water()],
    );

    expect(screen.getByRole("checkbox", { name: /Agua bacteriostática/ })).toBeChecked();
  });

  it("adds the selected add-on with the SAME button, after the pack — never before it", async () => {
    renderPanel(
      {
        addOns: [
          {
            id: WATER_ID,
            slug: "agua-bacteriostatica",
            sortOrder: 0,
            defaultVariantId: WATER_FREE_VARIANT_ID,
          },
        ],
      },
      [water()],
    );

    await addToCart();

    expect(addPackMock).toHaveBeenCalledWith(PACK_PRODUCT_ID, 1);
    expect(addMock).toHaveBeenCalledWith(WATER_FREE_VARIANT_ID, 1);
    // The pack first: a failure part-way must leave the basket holding the
    // thing the shopper came for, not only its accessory.
    expect(addPackMock.mock.invocationCallOrder[0]).toBeLessThan(
      addMock.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    );
  });

  /**
   * The pack IS in the basket at this point. The generic "could not add to
   * cart" told the shopper the opposite (spec 2026-09-24 §11, cause 4).
   */
  it("says the pack WAS added and names the add-on when only the add-on fails", async () => {
    addMock.mockRejectedValueOnce(
      new ApiError(409, { code: "OUT_OF_STOCK", message: "sold out", requestId: "req-3" }),
    );
    renderPanel(
      {
        addOns: [
          {
            id: WATER_ID,
            slug: "agua-bacteriostatica",
            sortOrder: 0,
            defaultVariantId: WATER_FREE_VARIANT_ID,
          },
        ],
      },
      [water()],
    );

    await addToCart();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "El pack se ha añadido al carrito, pero no se pudo añadir «Agua bacteriostática». Revisa tu carrito.",
    );
    expect(alert).not.toHaveTextContent("No se pudo añadir al carrito");
  });
});
