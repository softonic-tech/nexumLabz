import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { toMinor } from "@nexum/money";
import { cartItemSchema, type Cart } from "@nexum/contracts";
import { CartProvider, useCart } from "@/components/cart-provider";

/**
 * The cart provider's contract with its callers: does it stay quiet with no
 * cart, does it hydrate an existing one, does `add` take the response as state.
 * Plus the two error branches the UI actually depends on — that `add` REJECTS to
 * its caller (the add-to-cart button's error state is driven by it) and that a
 * failed mutation RE-READS rather than leaving a lie on screen.
 */
vi.mock("@/lib/api", () => ({
  readStoredCartToken: vi.fn((): string | null => null),
  clearStoredCartToken: vi.fn(),
  fetchCart: vi.fn(),
  addCartItem: vi.fn(),
  addPackToCart: vi.fn(),
  updateCartItemQuantity: vi.fn(),
  removeCartItem: vi.fn(),
  removePack: vi.fn(),
  applyDiscountCode: vi.fn(),
  removeDiscountCode: vi.fn(),
  // Real schema, not a mock — it is pure validation and the auto-apply tests
  // below rely on its actual bounds (trims, rejects empty) rather than a
  // second, hand-typed copy that could drift from `lib/api/cart.ts`'s own.
  discountCodeSchema: z.string().trim().min(1).max(64),
}));

// Analytics: the real line mapping, a recorded report.
vi.mock("@/lib/analytics/trackers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/analytics/trackers")>()),
  trackCartChange: vi.fn(),
}));

vi.mock("@/lib/referral/referral-cookie", () => ({
  readReferralDiscountCode: vi.fn((): string | null => null),
  clearReferralDiscountCookie: vi.fn(),
}));

import * as api from "@/lib/api";
import * as referralCookie from "@/lib/referral/referral-cookie";
import { trackCartChange } from "@/lib/analytics/trackers";

const TOKEN = "17I8KugQ3nQnQvJmXk9wYQ1cZ2bF4tR6sN8pL0aB1cD";
const VARIANT_ID = "8c2d1e0f-3a4b-4c5d-8e9f-0a1b2c3d4e5f";
const ITEM_ID = "5d4c3b2a-1e0f-4a9b-8c7d-6e5f4a3b2c1d";
const PACK_PRODUCT_ID = "9d2c1e0f-3a4b-4c5d-8e9f-0a1b2c3d4e5f";
const PACK_INSTANCE_ID = "0d2c1e0f-3a4b-4c5d-8e9f-0a1b2c3d4e5f";
const CODE = "SUMMER10";

/** A typed `Cart`; the money fields are branded, so they are minted, not literal. */
const cartWith = (itemCount: number, discountCode: string | null = null): Cart => ({
  id: "a0b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
  customerId: null,
  items: [],
  itemCount,
  totals: {
    currency: "EUR",
    subtotal: toMinor(0),
    discountTotal: toMinor(0),
    shippingTotal: toMinor(0),
    taxTotal: toMinor(0),
    grandTotal: toMinor(0),
  },
  discountCode,
  discountCodes: discountCode === null ? [] : [discountCode],
  problems: [],
  promotion: null,
  expiresAt: "2026-08-19T10:00:00.000Z",
  updatedAt: "2026-07-20T10:00:00.000Z",
});

const result = (cart: Cart) => ({ cart, issuedToken: null });

function CartProbe() {
  const {
    cart,
    itemCount,
    add,
    update,
    remove,
    addPack,
    removePack,
    applyDiscount,
    removeDiscount,
  } = useCart();
  const [error, setError] = useState<string | null>(null);
  const capture = (e: unknown) => setError(e instanceof Error ? e.message : "unknown");

  return (
    <div>
      <span data-testid="count">{itemCount}</span>
      <span data-testid="discount">{cart?.discountCode ?? ""}</span>
      <span data-testid="error">{error ?? ""}</span>
      <button onClick={() => void add(VARIANT_ID, 2).catch(capture)}>add</button>
      <button onClick={() => void update(ITEM_ID, 3)}>update</button>
      <button onClick={() => void remove(ITEM_ID)}>remove</button>
      <button onClick={() => void addPack(PACK_PRODUCT_ID, 2).catch(capture)}>add-pack</button>
      <button onClick={() => void removePack(PACK_INSTANCE_ID)}>remove-pack</button>
      <button onClick={() => void applyDiscount(CODE).catch(capture)}>apply-discount</button>
      <button onClick={() => void removeDiscount().catch(capture)}>remove-discount</button>
    </div>
  );
}

function renderProvider(locale: "es" | "en" = "es") {
  return render(
    <NextIntlClientProvider locale={locale} messages={{}}>
      <CartProvider>
        <CartProbe />
      </CartProvider>
    </NextIntlClientProvider>,
  );
}

describe("CartProvider", () => {
  beforeEach(() => {
    vi.mocked(api.readStoredCartToken).mockReset().mockReturnValue(null);
    vi.mocked(api.fetchCart).mockReset();
    vi.mocked(api.addCartItem).mockReset();
    vi.mocked(api.updateCartItemQuantity).mockReset();
    vi.mocked(api.removeCartItem).mockReset();
    vi.mocked(api.applyDiscountCode).mockReset();
    vi.mocked(api.removeDiscountCode).mockReset();
    vi.mocked(referralCookie.readReferralDiscountCode).mockReset().mockReturnValue(null);
    vi.mocked(referralCookie.clearReferralDiscountCookie).mockReset();
  });

  it("starts at zero and does not read the cart when no token is stored", () => {
    renderProvider();
    expect(screen.getByTestId("count")).toHaveTextContent("0");
    // GET /v1/cart CREATES a cart, so an unguarded read would mint one per visit.
    expect(api.fetchCart).not.toHaveBeenCalled();
  });

  it("loads the existing cart when a token is stored", async () => {
    vi.mocked(api.readStoredCartToken).mockReturnValue(TOKEN);
    vi.mocked(api.fetchCart).mockResolvedValue(result(cartWith(3)));

    renderProvider();

    await waitFor(() => expect(screen.getByTestId("count")).toHaveTextContent("3"));
  });

  it("keeps the last known cart when the read fails", async () => {
    vi.mocked(api.readStoredCartToken).mockReturnValue(TOKEN);
    vi.mocked(api.fetchCart).mockRejectedValue(new Error("network down"));

    renderProvider();

    await waitFor(() => expect(api.fetchCart).toHaveBeenCalled());
    expect(screen.getByTestId("count")).toHaveTextContent("0");
  });

  it("add() sends the variant id and quantity, and adopts the returned cart", async () => {
    vi.mocked(api.addCartItem).mockResolvedValue(result(cartWith(1)));

    renderProvider();
    await userEvent.click(screen.getByRole("button", { name: "add" }));

    await waitFor(() => expect(screen.getByTestId("count")).toHaveTextContent("1"));
    expect(api.addCartItem).toHaveBeenCalledWith(
      { variantId: VARIANT_ID, quantity: 2 },
      { locale: "es" },
    );
  });

  it("add() rejects to the caller instead of swallowing the failure", async () => {
    vi.mocked(api.addCartItem).mockRejectedValue(new Error("OUT_OF_STOCK"));

    renderProvider();
    await userEvent.click(screen.getByRole("button", { name: "add" }));

    await waitFor(() => expect(screen.getByTestId("error")).toHaveTextContent("OUT_OF_STOCK"));
    expect(screen.getByTestId("count")).toHaveTextContent("0");
  });

  it("update() adopts the returned cart", async () => {
    vi.mocked(api.updateCartItemQuantity).mockResolvedValue(result(cartWith(3)));

    renderProvider();
    await userEvent.click(screen.getByRole("button", { name: "update" }));

    await waitFor(() => expect(screen.getByTestId("count")).toHaveTextContent("3"));
    expect(api.updateCartItemQuantity).toHaveBeenCalledWith(ITEM_ID, 3, { locale: "es" });
  });

  it("re-reads from the server when a mutation fails", async () => {
    vi.mocked(api.readStoredCartToken).mockReturnValue(TOKEN);
    vi.mocked(api.fetchCart).mockResolvedValue(result(cartWith(2)));
    vi.mocked(api.removeCartItem).mockRejectedValue(new Error("conflict"));

    renderProvider();
    await waitFor(() => expect(screen.getByTestId("count")).toHaveTextContent("2"));

    await userEvent.click(screen.getByRole("button", { name: "remove" }));

    // Once on mount, once more to resync after the rejected removal.
    await waitFor(() => expect(vi.mocked(api.fetchCart).mock.calls.length).toBe(2));
    expect(screen.getByTestId("count")).toHaveTextContent("2");
  });

  it("addPack() sends the PRODUCT id, never a variant id, and adopts the returned cart", async () => {
    vi.mocked(api.addPackToCart).mockResolvedValue(result(cartWith(6)));

    renderProvider();
    await userEvent.click(screen.getByRole("button", { name: "add-pack" }));

    await waitFor(() => expect(screen.getByTestId("count")).toHaveTextContent("6"));
    expect(api.addPackToCart).toHaveBeenCalledWith(
      { packProductId: PACK_PRODUCT_ID, quantity: 2 },
      { locale: "es" },
    );
  });

  it("addPack() rejects to the caller instead of swallowing the failure", async () => {
    vi.mocked(api.addPackToCart).mockRejectedValue(new Error("CONFLICT"));

    renderProvider();
    await userEvent.click(screen.getByRole("button", { name: "add-pack" }));

    await waitFor(() => expect(screen.getByTestId("error")).toHaveTextContent("CONFLICT"));
    expect(screen.getByTestId("count")).toHaveTextContent("0");
  });

  it("removePack() adopts the returned cart", async () => {
    vi.mocked(api.removePack).mockResolvedValue(result(cartWith(0)));

    renderProvider();
    await userEvent.click(screen.getByRole("button", { name: "remove-pack" }));

    await waitFor(() => expect(api.removePack).toHaveBeenCalledWith(PACK_INSTANCE_ID, { locale: "es" }));
    expect(screen.getByTestId("count")).toHaveTextContent("0");
  });

  it("removePack() re-reads from the server when it fails, same as remove()", async () => {
    vi.mocked(api.readStoredCartToken).mockReturnValue(TOKEN);
    vi.mocked(api.fetchCart).mockResolvedValue(result(cartWith(2)));
    vi.mocked(api.removePack).mockRejectedValue(new Error("conflict"));

    renderProvider();
    await waitFor(() => expect(screen.getByTestId("count")).toHaveTextContent("2"));

    await userEvent.click(screen.getByRole("button", { name: "remove-pack" }));

    await waitFor(() => expect(vi.mocked(api.fetchCart).mock.calls.length).toBe(2));
    expect(screen.getByTestId("count")).toHaveTextContent("2");
  });

  it("applyDiscount() adopts the returned cart", async () => {
    vi.mocked(api.applyDiscountCode).mockResolvedValue(result(cartWith(4, CODE)));

    renderProvider();
    await userEvent.click(screen.getByRole("button", { name: "apply-discount" }));

    await waitFor(() => expect(screen.getByTestId("count")).toHaveTextContent("4"));
    expect(api.applyDiscountCode).toHaveBeenCalledWith(CODE, { locale: "es" });
  });

  it("applyDiscount() REJECTS to the caller instead of swallowing the refusal", async () => {
    // The one behaviour that separates it from `update`/`remove`. A refused
    // coupon has no visible consequence — the totals are identical whether the
    // code expired or the basket is below the minimum — so the coupon panel is
    // the only surface that can explain it, and a swallowed rejection here is a
    // field that silently does nothing.
    vi.mocked(api.applyDiscountCode).mockRejectedValue(new Error("BELOW_MINIMUM"));

    renderProvider();
    await userEvent.click(screen.getByRole("button", { name: "apply-discount" }));

    await waitFor(() => expect(screen.getByTestId("error")).toHaveTextContent("BELOW_MINIMUM"));
    // No resync: unlike a failed quantity change, nothing on screen is a lie.
    expect(api.fetchCart).not.toHaveBeenCalled();
  });

  it("removeDiscount() adopts the returned cart", async () => {
    vi.mocked(api.removeDiscountCode).mockResolvedValue(result(cartWith(5)));

    renderProvider();
    await userEvent.click(screen.getByRole("button", { name: "remove-discount" }));

    await waitFor(() => expect(screen.getByTestId("count")).toHaveTextContent("5"));
    expect(api.removeDiscountCode).toHaveBeenCalledWith({ locale: "es" });
  });

  it("removeDiscount() REJECTS to the caller too", async () => {
    vi.mocked(api.removeDiscountCode).mockRejectedValue(new Error("conflict"));

    renderProvider();
    await userEvent.click(screen.getByRole("button", { name: "remove-discount" }));

    await waitFor(() => expect(screen.getByTestId("error")).toHaveTextContent("conflict"));
  });

  it("asks the API for line names in the active locale", async () => {
    vi.mocked(api.readStoredCartToken).mockReturnValue(TOKEN);
    vi.mocked(api.fetchCart).mockResolvedValue(result(cartWith(1)));

    renderProvider("en");

    await waitFor(() => expect(api.fetchCart).toHaveBeenCalledWith({ locale: "en" }));
  });

  describe("referral auto-apply", () => {
    it("silently applies the referral code once the cart has loaded with none on it", async () => {
      vi.mocked(api.readStoredCartToken).mockReturnValue(TOKEN);
      vi.mocked(api.fetchCart).mockResolvedValue(result(cartWith(2, null)));
      vi.mocked(referralCookie.readReferralDiscountCode).mockReturnValue("REF10");
      vi.mocked(api.applyDiscountCode).mockResolvedValue(result(cartWith(2, "REF10")));

      renderProvider();

      await waitFor(() => expect(screen.getByTestId("discount")).toHaveTextContent("REF10"));
      expect(api.applyDiscountCode).toHaveBeenCalledWith(["REF10"], { locale: "es" });
      expect(referralCookie.clearReferralDiscountCookie).toHaveBeenCalled();
    });

    it("never fires when there is no referral cookie", async () => {
      vi.mocked(api.readStoredCartToken).mockReturnValue(TOKEN);
      vi.mocked(api.fetchCart).mockResolvedValue(result(cartWith(2, null)));
      vi.mocked(referralCookie.readReferralDiscountCode).mockReturnValue(null);

      renderProvider();

      await waitFor(() => expect(screen.getByTestId("count")).toHaveTextContent("2"));
      expect(api.applyDiscountCode).not.toHaveBeenCalled();
    });

    it("stacks the referral next to a code already on the cart, never replacing it", async () => {
      vi.mocked(api.readStoredCartToken).mockReturnValue(TOKEN);
      vi.mocked(api.fetchCart).mockResolvedValue(result(cartWith(2, "OWNCODE")));
      vi.mocked(referralCookie.readReferralDiscountCode).mockReturnValue("REF10");
      vi.mocked(api.applyDiscountCode).mockResolvedValue(
        result({ ...cartWith(2, "OWNCODE"), discountCodes: ["OWNCODE", "REF10"] }),
      );

      renderProvider();

      await waitFor(() => expect(referralCookie.clearReferralDiscountCookie).toHaveBeenCalled());
      expect(api.applyDiscountCode).toHaveBeenCalledWith(["OWNCODE", "REF10"], { locale: "es" });
      expect(screen.getByTestId("discount")).toHaveTextContent("OWNCODE");
    });

    it("never fires once both coupon slots are taken", async () => {
      vi.mocked(api.readStoredCartToken).mockReturnValue(TOKEN);
      vi.mocked(api.fetchCart).mockResolvedValue(
        result({ ...cartWith(2, "OWNCODE"), discountCodes: ["OWNCODE", "SECOND"] }),
      );
      vi.mocked(referralCookie.readReferralDiscountCode).mockReturnValue("REF10");

      renderProvider();

      await waitFor(() => expect(screen.getByTestId("discount")).toHaveTextContent("OWNCODE"));
      expect(api.applyDiscountCode).not.toHaveBeenCalled();
    });

    it("clears the cookie on a failed apply too, and never surfaces the failure", async () => {
      vi.mocked(api.readStoredCartToken).mockReturnValue(TOKEN);
      vi.mocked(api.fetchCart).mockResolvedValue(result(cartWith(2, null)));
      vi.mocked(referralCookie.readReferralDiscountCode).mockReturnValue("EXPIRED10");
      vi.mocked(api.applyDiscountCode).mockRejectedValue(new Error("EXPIRED"));

      renderProvider();

      await waitFor(() => expect(referralCookie.clearReferralDiscountCookie).toHaveBeenCalled());
      expect(screen.getByTestId("error")).toHaveTextContent("");
      expect(screen.getByTestId("discount")).toHaveTextContent("");
    });

    it("attempts at most once, even as the cart keeps changing", async () => {
      vi.mocked(api.readStoredCartToken).mockReturnValue(TOKEN);
      vi.mocked(api.fetchCart).mockResolvedValue(result(cartWith(2, null)));
      vi.mocked(referralCookie.readReferralDiscountCode).mockReturnValue("REF10");
      vi.mocked(api.applyDiscountCode).mockResolvedValue(result(cartWith(2, "REF10")));
      vi.mocked(api.updateCartItemQuantity).mockResolvedValue(result(cartWith(3, "REF10")));

      renderProvider();
      await waitFor(() => expect(screen.getByTestId("discount")).toHaveTextContent("REF10"));

      await userEvent.click(screen.getByRole("button", { name: "update" }));
      await waitFor(() => expect(screen.getByTestId("count")).toHaveTextContent("3"));

      expect(api.applyDiscountCode).toHaveBeenCalledTimes(1);
    });
  });

  it("useCart throws outside the provider", () => {
    const silence = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(() =>
        render(
          <NextIntlClientProvider locale="es" messages={{}}>
            <CartProbe />
          </NextIntlClientProvider>,
        ),
      ).toThrow(/useCart must be used inside CartProvider/);
    } finally {
      silence.mockRestore();
    }
  });
});

describe("CartProvider — analytics", () => {
  /** One cart line, parsed through the contract so a drifted fixture fails here. */
  const line = (overrides: Record<string, unknown>) =>
    cartItemSchema.parse({
      id: ITEM_ID,
      variantId: VARIANT_ID,
      productId: "1d2c1e0f-3a4b-4c5d-8e9f-0a1b2c3d4e5f",
      productSlug: "bpc-157",
      name: "BPC-157",
      variantName: "10 mg",
      sku: "BPC-10",
      imageUrl: null,
      quantity: 2,
      unitPriceGross: 6499,
      lineTotalGross: 12998,
      priceChanged: false,
      ...overrides,
    });
  const cartOf = (items: Cart["items"]): Cart => ({ ...cartWith(items.length), items });

  beforeEach(() => {
    vi.mocked(trackCartChange).mockReset();
    vi.mocked(api.readStoredCartToken).mockReset().mockReturnValue(TOKEN);
    vi.mocked(api.fetchCart).mockReset().mockResolvedValue(result(cartOf([line({})])));
    vi.mocked(api.removeCartItem).mockReset();
    vi.mocked(api.updateCartItemQuantity).mockReset();
    vi.mocked(api.addPackToCart).mockReset();
    vi.mocked(api.removePack).mockReset();
  });

  async function renderLoaded(): Promise<void> {
    renderProvider();
    await waitFor(() => expect(screen.getByTestId("count")).toHaveTextContent("1"));
  }

  it("remove() reports the removed line at its full quantity", async () => {
    vi.mocked(api.removeCartItem).mockResolvedValue(result(cartOf([])));
    await renderLoaded();

    await userEvent.click(screen.getByRole("button", { name: "remove" }));

    await waitFor(() =>
      expect(trackCartChange).toHaveBeenCalledWith(
        "remove_from_cart",
        [{ id: "BPC-10", name: "BPC-157", variant: "10 mg", category: null, price: 6499, quantity: 2 }],
        "EUR",
      ),
    );
  });

  it("update() reports only the difference, as an add when the quantity grew", async () => {
    vi.mocked(api.updateCartItemQuantity).mockResolvedValue(result(cartOf([line({ quantity: 3, lineTotalGross: 19497 })])));
    await renderLoaded();

    await userEvent.click(screen.getByRole("button", { name: "update" }));

    await waitFor(() =>
      expect(trackCartChange).toHaveBeenCalledWith("add_to_cart", [expect.objectContaining({ id: "BPC-10", quantity: 1 })], "EUR"),
    );
  });

  it("a failed mutation reports nothing", async () => {
    vi.mocked(api.removeCartItem).mockRejectedValue(new Error("conflict"));
    await renderLoaded();

    await userEvent.click(screen.getByRole("button", { name: "remove" }));

    await waitFor(() => expect(vi.mocked(api.fetchCart).mock.calls.length).toBe(2));
    expect(trackCartChange).not.toHaveBeenCalled();
  });

  it("addPack() reports the pack as its component lines, times the packs added", async () => {
    const component = (id: string, sku: string) =>
      line({ id, sku, quantity: 1, packProductId: PACK_PRODUCT_ID, packInstanceId: PACK_INSTANCE_ID });
    vi.mocked(api.addPackToCart).mockResolvedValue(
      result(cartOf([line({}), component("6d4c3b2a-1e0f-4a9b-8c7d-6e5f4a3b2c1d", "TB-5"), component("7d4c3b2a-1e0f-4a9b-8c7d-6e5f4a3b2c1d", "GHK-50")])),
    );
    await renderLoaded();

    await userEvent.click(screen.getByRole("button", { name: "add-pack" }));

    await waitFor(() =>
      expect(trackCartChange).toHaveBeenCalledWith(
        "add_to_cart",
        [expect.objectContaining({ id: "TB-5", quantity: 2 }), expect.objectContaining({ id: "GHK-50", quantity: 2 })],
        "EUR",
      ),
    );
  });

  it("removePack() reports every line of that pack instance", async () => {
    const packLine = line({ sku: "TB-5", quantity: 1, packProductId: PACK_PRODUCT_ID, packInstanceId: PACK_INSTANCE_ID });
    vi.mocked(api.fetchCart).mockResolvedValue(result(cartOf([packLine])));
    vi.mocked(api.removePack).mockResolvedValue(result(cartOf([])));
    await renderLoaded();

    await userEvent.click(screen.getByRole("button", { name: "remove-pack" }));

    await waitFor(() =>
      expect(trackCartChange).toHaveBeenCalledWith("remove_from_cart", [expect.objectContaining({ id: "TB-5", quantity: 1 })], "EUR"),
    );
  });
});
