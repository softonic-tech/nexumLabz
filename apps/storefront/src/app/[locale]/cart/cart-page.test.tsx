import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { Cart, CartProblem, Money } from "@nexum/contracts";
import { toMinor } from "@nexum/money";

import esMessages from "../../../../messages/es.json";

/**
 * The cart page's job beyond listing lines: refusing to send a customer into a
 * checkout the server is about to reject.
 *
 * `cart.problems` is server-computed and every entry carries a `message` written
 * in English for a log. The rule these tests enforce is that the CODE drives a
 * translated string and the server's prose is never rendered — a Spanish-default
 * storefront showing "This product is out of stock" is the failure mode.
 */

const cartState: { current: Cart | null } = { current: null };
vi.mock("@/components/cart-provider", () => ({
  MAX_LINE_QUANTITY: 99,
  useCart: () => ({
    cart: cartState.current,
    itemCount: cartState.current?.itemCount ?? 0,
    add: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    refresh: vi.fn(),
    reset: vi.fn(),
    // NOT typechecked against `CartContextValue` — this literal is structurally
    // whatever it says it is. A consumer added to the page (the coupon panel)
    // reads these two, and omitting them here is `undefined is not a function`
    // at render time rather than a compile error.
    applyDiscount: vi.fn(),
    removeDiscount: vi.fn(),
  }),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...p}>
      {children}
    </a>
  ),
}));

/**
 * The free-shipping threshold is read from the API by this hook; the seam is
 * the hook, so no test here makes a network call.
 */
const freeShippingState: { current: Money | null } = { current: null };
vi.mock("@/lib/cart/use-free-shipping-threshold", () => ({
  useFreeShippingThreshold: () => freeShippingState.current,
}));

import CartPage from "./page";

const ITEM_ID = "b0b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d";

function cart(problems: readonly CartProblem[] = []): Cart {
  return {
    id: "a0b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
    customerId: null,
    items: [
      {
        id: ITEM_ID,
        variantId: "8c2d1e0f-3a4b-4c5d-8e9f-0a1b2c3d4e5f",
        productId: "3f1a5f4e-1c2b-4f6a-9d3e-2b7c8a9d0e11",
        productSlug: "creatine",
        name: "Creatina",
        variantName: null,
        sku: "NX-CRE-300",
        imageUrl: null,
        quantity: 2,
        unitPriceGross: toMinor(3450),
        lineTotalGross: toMinor(6900),
        priceChanged: false,
        packProductId: null,
        packInstanceId: null,
        category: null,
        freeQuantity: 0,
      },
    ],
    itemCount: 2,
    totals: {
      currency: "EUR",
      subtotal: toMinor(6900),
      discountTotal: toMinor(0),
      shippingTotal: toMinor(0),
      taxTotal: toMinor(1197),
      grandTotal: toMinor(6900),
    },
    discountCode: null,
  discountCodes: [],
    problems: [...problems],
    promotion: null,
    expiresAt: "2026-08-19T10:00:00.000Z",
    updatedAt: "2026-07-20T10:00:00.000Z",
  };
}

function renderCart() {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <CartPage />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  cartState.current = cart();
  freeShippingState.current = null;
});

describe("CartPage", () => {
  it("shows how much is missing for free shipping, from the API's threshold", () => {
    freeShippingState.current = { amount: toMinor(25_000), currency: "EUR" };
    renderCart();
    // 250,00 € − 69,00 € of basket.
    expect(
      (screen.getByTestId("free-shipping-hint").textContent ?? "").replace(/\s/g, " "),
    ).toBe("Te faltan 181,00 € para el envío gratis");
  });

  it("shows 'Envío gratis' once the basket reaches the threshold", () => {
    freeShippingState.current = { amount: toMinor(6_900), currency: "EUR" };
    renderCart();
    expect(screen.getByTestId("free-shipping-hint")).toHaveTextContent("Envío gratis");
  });

  it("shows no free-shipping hint when the API reports no store-wide threshold", () => {
    renderCart();
    expect(screen.queryByTestId("free-shipping-hint")).not.toBeInTheDocument();
  });

  it("links to checkout when the cart is clean", () => {
    renderCart();
    expect(screen.getByRole("link", { name: "Finalizar compra" })).toHaveAttribute(
      "href",
      "/checkout",
    );
    expect(screen.queryByTestId("cart-problems")).not.toBeInTheDocument();
  });

  it("renders a TRANSLATED problem, never the server's English message", () => {
    cartState.current = cart([
      { itemId: ITEM_ID, code: "OUT_OF_STOCK", message: "This product is out of stock" },
    ]);
    renderCart();

    const panel = screen.getByTestId("cart-problems");
    expect(panel).toHaveTextContent("Creatina: agotado.");
    expect(panel).not.toHaveTextContent("out of stock");
  });

  it("interpolates the quantity the server says can actually be supplied", () => {
    cartState.current = cart([
      {
        itemId: ITEM_ID,
        code: "INSUFFICIENT_STOCK",
        message: "Only 1 available",
        availableQuantity: 1,
      },
    ]);
    renderCart();

    expect(screen.getByTestId("cart-problems")).toHaveTextContent(
      "Creatina: solo quedan 1 unidades disponibles.",
    );
  });

  it("BLOCKS checkout for a problem the payment would fail on", () => {
    // A disabled <span>, not a disabled <Link>: `disabled` on an anchor does
    // nothing at all, so the customer would still reach a checkout the server is
    // about to refuse — after their card is charged, in the worst case.
    cartState.current = cart([
      { itemId: ITEM_ID, code: "OUT_OF_STOCK", message: "gone" },
    ]);
    renderCart();

    expect(screen.queryByRole("link", { name: "Finalizar compra" })).not.toBeInTheDocument();
    expect(screen.getByTestId("checkout-blocked")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByTestId("cart-problems")).toHaveTextContent(
      "Corrige los problemas indicados",
    );
  });

  it("does NOT block on PRICE_CHANGED — it is information, not an obstacle", () => {
    // The checkout re-prices from live variants anyway, so the figure confirmed
    // is the figure charged. Blocking here would strand a customer on a price
    // that moved by a cent.
    cartState.current = cart([
      { itemId: ITEM_ID, code: "PRICE_CHANGED", message: "price moved" },
    ]);
    renderCart();

    expect(screen.getByRole("link", { name: "Finalizar compra" })).toBeInTheDocument();
    expect(screen.getByTestId("cart-problems")).toHaveTextContent(
      "Creatina: el precio se ha actualizado",
    );
    expect(screen.getByTestId("cart-problems")).not.toHaveTextContent(
      "Corrige los problemas indicados",
    );
  });

  it("still describes a problem whose line has already gone", () => {
    // `present()` drops an unrenderable line from `items` but keeps its problem,
    // so the lookup must survive a miss rather than printing "undefined: …".
    cartState.current = cart([
      {
        itemId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
        code: "PRODUCT_UNAVAILABLE",
        message: "gone",
      },
    ]);
    renderCart();

    expect(screen.getByTestId("cart-problems")).toHaveTextContent(
      "Un artículo de tu carrito: ya no está a la venta.",
    );
  });

  it("renders the coupon panel inside the totals panel", () => {
    // The panel used to be a two-child flex row; the coupon field only reads as
    // a line ABOVE the total because that row was wrapped in a column.
    renderCart();
    // CONTAINMENT, not mere presence. Two `toBeInTheDocument` calls passed even
    // when the form was hoisted completely out of the totals panel, so this
    // asserted nothing about the restructure it claims to protect.
    const panel = screen.getByTestId("cart-totals-panel");
    expect(within(panel).getByTestId("cart-discount-form")).toBeInTheDocument();
    expect(within(panel).getByLabelText("Código de descuento")).toBeInTheDocument();
    // ...and the coupon field sits ABOVE the total inside that same panel.
    expect(within(panel).getByText("Total")).toBeInTheDocument();
  });

  it("shows the grand total only — tax is inside it, never added to it", () => {
    renderCart();
    // 6900 minor units VAT-inclusive, shown twice: once as the single line's
    // total and once as the grand total. 1197 is the VAT component ALREADY
    // inside it — rendering a sum would overstate the charge by 21%.
    expect(screen.getAllByText(/69,00/)).toHaveLength(2);
    expect(screen.queryByText(/83,49/)).not.toBeInTheDocument();
    expect(screen.queryByText(/11,97/)).not.toBeInTheDocument();
  });
});
