import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchFreeShippingThreshold } from "@/lib/api/shipping";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = "https://api.test";
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchFreeShippingThreshold", () => {
  it("GETs the public threshold and returns it parsed against the contract", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse({ threshold: { amount: 25_000, currency: "EUR" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const threshold = await fetchFreeShippingThreshold();

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.test/v1/shipping/free-shipping");
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: "GET" });
    expect(threshold).toEqual({ amount: 25_000, currency: "EUR" });
  });

  it("passes a null threshold through — no single figure applies everywhere", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ threshold: null })));

    expect(await fetchFreeShippingThreshold()).toBeNull();
  });

  it("rejects a body that drifted from the contract instead of trusting it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ threshold: { amount: 250.0001, currency: "EUR" } })),
    );

    await expect(fetchFreeShippingThreshold()).rejects.toThrow();
  });
});
