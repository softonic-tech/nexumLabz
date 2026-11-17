import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toMinor } from "@nexum/money";
import { cartItemSchema, type Cart } from "@nexum/contracts";

vi.mock("./trackers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./trackers")>()),
  trackEvent: vi.fn(),
}));

const { trackEvent } = await import("./trackers");
const { useTrackCartOnce } = await import("./use-track-cart");

function cart(lines: number): Cart {
  const items = Array.from({ length: lines }, (_, index) =>
    cartItemSchema.parse({
      id: `5d4c3b2a-1e0f-4a9b-8c7d-6e5f4a3b2c1${index}`,
      variantId: "8c2d1e0f-3a4b-4c5d-8e9f-0a1b2c3d4e5f",
      productId: "1d2c1e0f-3a4b-4c5d-8e9f-0a1b2c3d4e5f",
      productSlug: "bpc-157",
      name: "BPC-157",
      variantName: null,
      sku: `BPC-${index}`,
      imageUrl: null,
      quantity: 1,
      unitPriceGross: 6499,
      lineTotalGross: 6499,
      priceChanged: false,
    }),
  );
  return {
    id: "a0b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
    customerId: null,
    items,
    itemCount: lines,
    totals: {
      currency: "EUR",
      subtotal: toMinor(6499 * lines),
      discountTotal: toMinor(0),
      shippingTotal: toMinor(0),
      taxTotal: toMinor(0),
      grandTotal: toMinor(6499 * lines),
    },
    discountCode: null,
    discountCodes: [],
    problems: [],
    promotion: null,
    expiresAt: "2026-08-19T10:00:00.000Z",
    updatedAt: "2026-07-20T10:00:00.000Z",
  };
}

beforeEach(() => {
  vi.mocked(trackEvent).mockReset();
});

afterEach(() => {
  vi.mocked(trackEvent).mockReset();
});

describe("useTrackCartOnce", () => {
  it("waits for a cart with lines, then reports it once with the cart's lines and total", () => {
    const { rerender } = renderHook(({ c }: { c: Cart | null }) => useTrackCartOnce("begin_checkout", true, c), {
      initialProps: { c: null as Cart | null },
    });
    expect(trackEvent).not.toHaveBeenCalled();

    rerender({ c: cart(0) });
    expect(trackEvent).not.toHaveBeenCalled();

    rerender({ c: cart(2) });
    rerender({ c: cart(3) });
    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith(
      expect.objectContaining({ name: "begin_checkout", value: 12998, currency: "EUR", items: [expect.objectContaining({ id: "BPC-0" }), expect.objectContaining({ id: "BPC-1" })] }),
    );
  });

  it("re-arms when the drawer closes, so each opening is one view_cart", () => {
    const c = cart(1);
    const { rerender } = renderHook(({ open }: { open: boolean }) => useTrackCartOnce("view_cart", open, c), {
      initialProps: { open: false },
    });
    rerender({ open: true });
    rerender({ open: true });
    rerender({ open: false });
    rerender({ open: true });

    expect(trackEvent).toHaveBeenCalledTimes(2);
  });
});
