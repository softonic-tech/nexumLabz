import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  OrderNotFoundError,
  fetchOrderPaymentStatus,
} from "@/lib/api/order-status";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const PAID = {
  orderNumber: "NX-2026-000123",
  status: "PAID",
  isPaid: true,
  isTerminal: false,
};

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = "https://api.test";
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.NEXT_PUBLIC_API_URL;
});

describe("fetchOrderPaymentStatus", () => {
  it("calls the public status route for the given order", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(PAID));
    vi.stubGlobal("fetch", fetchMock);

    await fetchOrderPaymentStatus("NX-2026-000123");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://api.test/v1/payments/orders/NX-2026-000123/status",
    );
  });

  it("never serves the answer from cache", async () => {
    // The entire purpose of this call is that the answer changes underneath us.
    // A cached body leaves the processing screen spinning on a stale "pending".
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(PAID));
    vi.stubGlobal("fetch", fetchMock);

    await fetchOrderPaymentStatus("NX-2026-000123");

    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ cache: "no-store" });
  });

  it("percent-encodes the order number into the path", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(PAID));
    vi.stubGlobal("fetch", fetchMock);

    await fetchOrderPaymentStatus("NX/../admin");

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://api.test/v1/payments/orders/NX%2F..%2Fadmin/status",
    );
  });

  it("parses the response rather than trusting it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(PAID)));

    const status = await fetchOrderPaymentStatus("NX-2026-000123");

    expect(status).toEqual(PAID);
  });

  it("REJECTS a body whose status is not a known order status", async () => {
    // A drifted API must fail loudly here. Rendering "paid" off an unrecognised
    // value is exactly the failure this schema exists to prevent.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ ...PAID, status: "TOTALLY_FINE" })),
    );

    await expect(fetchOrderPaymentStatus("NX-2026-000123")).rejects.toThrow();
  });

  it("REJECTS a body carrying unexpected extra fields", async () => {
    // `orderStatusResponseSchema` is `.strict()`; a silently-dropped new field
    // is a shape change we want to hear about.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ ...PAID, grandTotal: 4999 })),
    );

    await expect(fetchOrderPaymentStatus("NX-2026-000123")).rejects.toThrow();
  });

  it("raises a DISTINCT error for 404 so the caller can stop polling", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({}, 404)));

    await expect(fetchOrderPaymentStatus("NX-2026-000123")).rejects.toBeInstanceOf(
      OrderNotFoundError,
    );
  });

  it("raises a plain error for a 5xx, which the caller retries", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({}, 503)));

    // Not an OrderNotFoundError: a 503 is transient and the processing screen
    // must keep asking rather than telling the customer their order is gone.
    const error = await fetchOrderPaymentStatus("NX-2026-000123").catch(
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(OrderNotFoundError);
    expect(String(error)).toContain("503");
  });

  it("fails fast when the API origin is not configured", async () => {
    delete process.env.NEXT_PUBLIC_API_URL;
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(PAID)));

    await expect(fetchOrderPaymentStatus("NX-2026-000123")).rejects.toThrow(
      /NEXT_PUBLIC_API_URL/,
    );
  });
});
