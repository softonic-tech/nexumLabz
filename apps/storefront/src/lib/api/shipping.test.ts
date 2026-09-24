import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchFreeShippingThreshold, fetchServicePoints } from "@/lib/api/shipping";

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

describe("fetchServicePoints", () => {
  const RATE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

  it("POSTs the rate + destination, with an explicit null city, and parses the answer", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse({ status: "NONE_NEARBY", points: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchServicePoints({ rateId: RATE_ID, countryCode: "ES", postalCode: " 50002 " });

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.test/v1/shipping/service-points");
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init).toMatchObject({ method: "POST" });
    expect(JSON.parse(String(init?.body))).toEqual({
      rateId: RATE_ID,
      countryCode: "ES",
      postalCode: "50002",
      city: null,
    });
    expect(result).toEqual({ status: "NONE_NEARBY", points: [] });
  });

  it("rejects a point that drifted from the contract (numeric id) instead of rendering it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          status: "OK",
          points: [
            {
              id: 12188365,
              name: "PAPELERIA PILI",
              shopType: "servicepoint",
              street: "CALLE",
              houseNumber: "",
              postalCode: "50002",
              city: "ZARAGOZA",
              countryCode: "ES",
              distanceMeters: 1089,
              openingHours: {
                monday: null,
                tuesday: null,
                wednesday: null,
                thursday: null,
                friday: null,
                saturday: null,
                sunday: null,
              },
            },
          ],
        }),
      ),
    );

    await expect(
      fetchServicePoints({ rateId: RATE_ID, countryCode: "ES", postalCode: "50002" }),
    ).rejects.toThrow();
  });

  it("refuses to send an empty postcode rather than spend a request on it", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchServicePoints({ rateId: RATE_ID, countryCode: "ES", postalCode: "  " })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
