import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { Cart } from "@nexum/contracts";
import { toMinor } from "@nexum/money";

import esMessages from "../../messages/es.json";

/**
 * The coupon panel.
 *
 * WHY `@/lib/api` IS NOT MOCKED HERE, AND MUST NOT BE. `isApiError` is
 * `error instanceof ApiError`. The storefront's usual pattern — `vi.mock("@/lib/api")`
 * with a factory — replaces that module for the COMPONENT while a test
 * constructing an `ApiError` from the real module gets a different class object.
 * Every `instanceof` then returns false, every refusal falls through to the
 * generic branch, and a suite asserting "a specific reason renders a specific
 * message" passes while proving the exact opposite. So the seam here is the CART
 * PROVIDER: `useCart().applyDiscount` rejects with a REAL `ApiError`, from the
 * same module instance the component imports.
 */

const applyDiscount = vi.fn<(code: string) => Promise<void>>();
const removeDiscount = vi.fn<() => Promise<void>>();
const cartState: { current: Cart | null } = { current: null };

vi.mock("@/components/cart-provider", () => ({
  MAX_LINE_QUANTITY: 99,
  useCart: () => ({
    cart: cartState.current,
    itemCount: cartState.current?.itemCount ?? 0,
    add: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    applyDiscount,
    removeDiscount,
    refresh: vi.fn(),
    reset: vi.fn(),
  }),
}));

import { ApiError } from "@/lib/api";
import { CartDiscountForm } from "./cart-discount-form";

/** Copy asserted on, read from the catalog so a reworded string moves both. */
const M = esMessages.cart.discount;

function cart(discountCode: string | null = null, discountTotal = 0): Cart {
  return {
    id: "a0b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
    customerId: null,
    items: [],
    itemCount: 1,
    totals: {
      currency: "EUR",
      subtotal: toMinor(6900),
      discountTotal: toMinor(discountTotal),
      shippingTotal: toMinor(0),
      taxTotal: toMinor(1197),
      grandTotal: toMinor(6900 - discountTotal),
    },
    discountCode,
    discountCodes: discountCode === null ? [] : [discountCode],
    problems: [],
    promotion: null,
    expiresAt: "2026-08-19T10:00:00.000Z",
    updatedAt: "2026-07-20T10:00:00.000Z",
  };
}

/** A refusal shaped exactly as the platform's exception filter sends one. */
function refusal(reason: string): ApiError {
  return new ApiError(400, {
    code: "VALIDATION_FAILED",
    // Untranslated English written for a log line. It must never reach a pixel.
    message: "Cart total is below the minimum for this discount.",
    requestId: "req_01H8XK",
    reason,
  });
}

function renderForm() {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <CartDiscountForm />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  cartState.current = cart();
  applyDiscount.mockReset();
  removeDiscount.mockReset();
});

describe("CartDiscountForm", () => {
  it("sends the typed code and clears the field", async () => {
    applyDiscount.mockResolvedValue(undefined);
    renderForm();

    await userEvent.type(screen.getByLabelText(M.label), "SUMMER10");
    await userEvent.click(screen.getByRole("button", { name: M.apply }));

    expect(applyDiscount).toHaveBeenCalledWith("SUMMER10");
    await waitFor(() => expect(screen.getByLabelText(M.label)).toHaveValue(""));
  });

  it("trims before sending, so a pasted code with spaces still works", async () => {
    applyDiscount.mockResolvedValue(undefined);
    renderForm();

    await userEvent.type(screen.getByLabelText(M.label), "  SUMMER10  ");
    await userEvent.click(screen.getByRole("button", { name: M.apply }));

    expect(applyDiscount).toHaveBeenCalledWith("SUMMER10");
  });

  it("never spends a request on an empty box", async () => {
    renderForm();

    await userEvent.click(screen.getByRole("button", { name: M.apply }));

    expect(applyDiscount).not.toHaveBeenCalled();
    expect(await screen.findByTestId("cart-discount-error")).toHaveTextContent(M.invalidCode);
  });

  it("renders the applied state — the code, the deduction and a way out", () => {
    cartState.current = cart("SUMMER10", 500);
    renderForm();

    const panel = screen.getByTestId("cart-discount-applied");
    expect(panel).toHaveTextContent("Código SUMMER10 aplicado");
    // `discountTotal` is a positive minor amount already taken out of the grand
    // total, so it reads as a deduction.
    expect(panel).toHaveTextContent("−5,00");
    // The entry form is GONE: a code is attached, so there is nothing to type.
    expect(screen.queryByTestId("cart-discount-form")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: M.remove })).toBeInTheDocument();
  });

  it("detaches the code when the shopper removes it", async () => {
    cartState.current = cart("SUMMER10", 500);
    removeDiscount.mockResolvedValue(undefined);
    renderForm();

    await userEvent.click(screen.getByRole("button", { name: M.remove }));

    expect(removeDiscount).toHaveBeenCalledTimes(1);
  });

  it("renders the SPECIFIC reason the API named, not the generic message", async () => {
    // The whole point of `ApiError.reason`: every coupon refusal is
    // VALIDATION_FAILED, so without the sub-code "spend EUR 10 more" and "that
    // code expired" are the same response — and one of them is fixable.
    applyDiscount.mockRejectedValue(refusal("BELOW_MINIMUM"));
    renderForm();

    await userEvent.type(screen.getByLabelText(M.label), "SUMMER10");
    await userEvent.click(screen.getByRole("button", { name: M.apply }));

    const alert = await screen.findByTestId("cart-discount-error");
    expect(alert).toHaveTextContent(M.belowMinimum);
    // If `instanceof` had gone wrong across module instances, THIS is the line
    // that fails rather than the one above.
    expect(alert).not.toHaveTextContent(M.generic);
    // And the server's English prose never reaches the customer.
    expect(alert).not.toHaveTextContent("below the minimum");
  });

  it("tells apart two reasons that share one ErrorCode", async () => {
    applyDiscount.mockRejectedValue(refusal("EXPIRED"));
    renderForm();

    await userEvent.type(screen.getByLabelText(M.label), "SUMMER10");
    await userEvent.click(screen.getByRole("button", { name: M.apply }));

    const alert = await screen.findByTestId("cart-discount-error");
    expect(alert).toHaveTextContent(M.expired);
    expect(alert).not.toHaveTextContent(M.belowMinimum);
  });

  it("falls back to the generic message for a reason this build does not know", async () => {
    // The enum is free to gain members server-side without a client deploy, and
    // "that did not work" is the only honest thing to say about a refusal whose
    // meaning we cannot look up.
    applyDiscount.mockRejectedValue(refusal("SEASONAL_BLACKOUT"));
    renderForm();

    await userEvent.type(screen.getByLabelText(M.label), "SUMMER10");
    await userEvent.click(screen.getByRole("button", { name: M.apply }));

    const alert = await screen.findByTestId("cart-discount-error");
    expect(alert).toHaveTextContent(M.generic);
    expect(alert).not.toHaveTextContent("SEASONAL_BLACKOUT");
  });

  it("does not pass a verdict on a failure that never reached our API", async () => {
    // A dropped connection tells us nothing about the code, so claiming it
    // expired would be a lie the shopper acts on.
    applyDiscount.mockRejectedValue(new Error("network down"));
    renderForm();

    await userEvent.type(screen.getByLabelText(M.label), "SUMMER10");
    await userEvent.click(screen.getByRole("button", { name: M.apply }));

    const alert = await screen.findByTestId("cart-discount-error");
    expect(alert).toHaveTextContent(M.generic);
    expect(alert).not.toHaveTextContent("network down");
  });

  it("surfaces a failed removal instead of leaving the code silently attached", async () => {
    cartState.current = cart("SUMMER10", 500);
    removeDiscount.mockRejectedValue(new Error("conflict"));
    renderForm();

    await userEvent.click(screen.getByRole("button", { name: M.remove }));

    expect(await screen.findByTestId("cart-discount-error")).toHaveTextContent(M.generic);
  });
});
