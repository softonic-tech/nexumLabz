import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { AddToCart } from "@/components/add-to-cart";
import { ApiError } from "@/lib/api/http";
import esMessages from "../../messages/es.json";

const addMock = vi.fn();
vi.mock("@/components/cart-provider", async () => {
  // `MAX_LINE_QUANTITY` is a real constant the component clamps against, so the
  // mock imports it rather than restating 99 — a mocked ceiling that drifts from
  // the API's would make the clamping test assert nothing.
  const actual = await vi.importActual<typeof import("@/components/cart-provider")>(
    "@/components/cart-provider",
  );
  return {
    MAX_LINE_QUANTITY: actual.MAX_LINE_QUANTITY,
    useCart: () => ({
      cart: null,
      itemCount: 0,
      add: addMock,
      update: vi.fn(),
      remove: vi.fn(),
      refresh: vi.fn(),
      reset: vi.fn(),
    }),
  };
});

const VARIANT_ID = "8c2d1e0f-3a4b-4c5d-8e9f-0a1b2c3d4e5f";

function renderAddToCart(variantId = VARIANT_ID, disabled = false) {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <AddToCart variantId={variantId} disabled={disabled} />
    </NextIntlClientProvider>,
  );
}

describe("AddToCart", () => {
  /**
   * THE BRACES ARE LOAD-BEARING. Do not shorten this to
   * `beforeEach(() => addMock.mockReset())`.
   *
   * Vitest treats a FUNCTION returned from `beforeEach` as a teardown callback
   * and invokes it after the test. `mockReset()` returns the mock itself, so the
   * concise form registers the mock AS ITS OWN TEARDOWN — meaning `add()` is
   * called once more after every test, with whatever implementation that test
   * installed, and with nobody awaiting the result.
   *
   * For a resolving mock that is invisible. For `mockRejectedValue` it produces
   * a genuinely unhandled rejection, which the runner attributes to the test
   * that just passed. That is what previously made the error paths below appear
   * untestable and got them documented as a React 19 / jsdom artifact; they are
   * not, and they are asserted here.
   */
  beforeEach(() => {
    addMock.mockReset();
  });

  it("adds the chosen quantity of the VARIANT and confirms", async () => {
    // The variant is the sellable unit: it carries the SKU, the price and the
    // stock, so the cart API takes a variant UUID and never a product id.
    addMock.mockResolvedValue(undefined);
    renderAddToCart();
    const qty = screen.getByLabelText("Cantidad");
    await userEvent.clear(qty);
    await userEvent.type(qty, "3");
    await userEvent.click(screen.getByRole("button", { name: "Añadir al carrito" }));
    expect(addMock).toHaveBeenCalledWith(VARIANT_ID, 3);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Añadido/ })).toBeInTheDocument(),
    );
  });

  it("clamps a blank or invalid quantity to a minimum of 1", async () => {
    addMock.mockResolvedValue(undefined);
    renderAddToCart();
    const qty = screen.getByLabelText("Cantidad");
    await userEvent.clear(qty);
    await userEvent.type(qty, "0");
    await userEvent.click(screen.getByRole("button", { name: "Añadir al carrito" }));
    expect(addMock).toHaveBeenCalledWith(VARIANT_ID, 1);
  });

  it("clamps above the API's per-line ceiling instead of sending a 400", async () => {
    addMock.mockResolvedValue(undefined);
    renderAddToCart();
    const qty = screen.getByLabelText("Cantidad");
    await userEvent.clear(qty);
    await userEvent.type(qty, "500");
    await userEvent.click(screen.getByRole("button", { name: "Añadir al carrito" }));
    expect(addMock).toHaveBeenCalledWith(VARIANT_ID, 99);
  });

  it("does not call the cart at all when the variant is unbuyable", async () => {
    renderAddToCart(VARIANT_ID, true);
    const button = screen.getByRole("button", { name: "Añadir al carrito" });
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(addMock).not.toHaveBeenCalled();
  });

  it("renders a TRANSLATED message for an API error code, never the API's own prose", async () => {
    // The thrown ApiError's `.message` is "API request failed (409
    // OUT_OF_STOCK): Out of stock" — untranslated English. The component must
    // branch on `.code` against messages/es.json instead.
    addMock.mockRejectedValue(
      new ApiError(409, {
        code: "OUT_OF_STOCK",
        message: "This product is out of stock",
        requestId: "req-1",
      }),
    );
    renderAddToCart();
    await userEvent.click(screen.getByRole("button", { name: "Añadir al carrito" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Este producto se ha agotado. Vuelve a intentarlo más tarde.");
    expect(alert).not.toHaveTextContent("out of stock");
  });

  it("falls back to the generic message for a failure that never reached our API", async () => {
    // A dropped connection carries no envelope, so we know nothing about the
    // cart's state and must not claim the item sold out.
    addMock.mockRejectedValue(new TypeError("Failed to fetch"));
    renderAddToCart();
    await userEvent.click(screen.getByRole("button", { name: "Añadir al carrito" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No se pudo añadir al carrito. Inténtalo de nuevo.",
    );
  });
});
