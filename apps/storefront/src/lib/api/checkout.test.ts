import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CART_TOKEN_COOKIE } from "@/lib/api/cart-token";
import {
  fetchShippingQuote,
  newIdempotencyKey,
  startCheckout,
} from "@/lib/api/checkout";

const TOKEN = "17I8KugQ3nQnQvJmXk9wYQ1cZ2bF4tR6sN8pL0aB1cD";
const CART_ID = "a0b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d";
const RATE_ID = "c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f";

/**
 * A complete shipping address.
 *
 * Note the EXPLICIT nulls. `addressFieldsSchema` uses `.nullable()`, not
 * `.nullish()`, so `company`, `line2` and `region` are REQUIRED keys —
 * omitting them is a 400 listing three fields, which is the single most likely
 * mistake a checkout form will make. At checkout `phone` and `houseNumber` are
 * required values (`checkoutShippingAddressSchema`, Sendcloud spec §3.4).
 */
const ADDRESS = {
  firstName: "Ada",
  lastName: "Lovelace",
  company: null,
  line1: "Calle Mayor",
  houseNumber: "1",
  line2: null,
  city: "Madrid",
  region: null,
  postalCode: "28013",
  countryCode: "ES",
  phone: "+34600000000",
};

const QUOTE = {
  countryCode: "ES",
  currency: "EUR",
  destinationServed: true,
  subtotalGross: 3980,
  weightGrams: 600,
  options: [
    {
      rateId: RATE_ID,
      // A locale-keyed record, like every other user-facing name the API sends.
      name: { es: "Estándar", en: "Standard" },
      currency: "EUR",
      priceGross: 295,
      isFree: false,
    },
  ],
};

const SESSION = {
  orderNumber: "NX-2026-000001",
  checkoutUrl: "https://whop.com/checkout/ch_test_abc/",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function wipeCookies(): void {
  for (const pair of document.cookie.split(";")) {
    const name = pair.split("=")[0]?.trim();
    if (name) document.cookie = `${name}=; path=/; max-age=0`;
  }
}

function initOf(fetchMock: ReturnType<typeof vi.fn<typeof fetch>>, index = 0): RequestInit {
  return fetchMock.mock.calls[index]?.[1] ?? {};
}

function headersOf(
  fetchMock: ReturnType<typeof vi.fn<typeof fetch>>,
  index = 0,
): Record<string, string> {
  const headers = initOf(fetchMock, index).headers;
  return headers === undefined ? {} : (headers as Record<string, string>);
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = "https://api.test";
  wipeCookies();
});

afterEach(() => {
  vi.unstubAllGlobals();
  wipeCookies();
  delete process.env.NEXT_PUBLIC_API_URL;
});

describe("fetchShippingQuote", () => {
  it("POSTs a destination only — never a subtotal or a weight", async () => {
    // A request able to state its own subtotal could buy the free-shipping
    // bracket for nothing; one able to state its own weight could ship 20 kg at
    // the 500 g rate. Both are read from the caller's own cart, server-side.
    document.cookie = `${CART_TOKEN_COOKIE}=${TOKEN}; path=/`;
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(QUOTE));
    vi.stubGlobal("fetch", fetchMock);

    await fetchShippingQuote({ countryCode: "ES", postalCode: "28013" });

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.test/v1/shipping/quote");
    expect(initOf(fetchMock)).toMatchObject({ method: "POST", cache: "no-store" });
    expect(initOf(fetchMock).body).toBe('{"countryCode":"ES","postalCode":"28013"}');
    expect(headersOf(fetchMock)["x-cart-token"]).toBe(TOKEN);
  });

  it("defaults the postal code to an explicit null", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(QUOTE));
    vi.stubGlobal("fetch", fetchMock);

    await fetchShippingQuote({ countryCode: "ES" });

    expect(initOf(fetchMock).body).toBe('{"countryCode":"ES","postalCode":null}');
  });

  it("treats an unserved destination as an ORDINARY answer, not an error", async () => {
    // A shopper changing the country dropdown is asking a normal question. The
    // API answers 200 with destinationServed:false, and callers render it.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({ ...QUOTE, countryCode: "US", destinationServed: false, options: [] }),
      ),
    );

    const quote = await fetchShippingQuote({ countryCode: "US" });

    expect(quote.destinationServed).toBe(false);
    expect(quote.options).toEqual([]);
  });

  it("REJECTS a country code that is not ISO-3166-1 alpha-2 uppercase", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(QUOTE));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchShippingQuote({ countryCode: "es" })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("startCheckout", () => {
  const VALID = {
    cartId: CART_ID,
    email: "Ada@Example.com",
    shippingAddress: ADDRESS,
    shippingMethodId: RATE_ID,
    acceptedTermsVersion: "2026-01",
  };

  it("POSTs the session request and returns the hosted checkout URL", async () => {
    document.cookie = `${CART_TOKEN_COOKIE}=${TOKEN}; path=/`;
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(SESSION, 201));
    vi.stubGlobal("fetch", fetchMock);

    const session = await startCheckout(VALID);

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.test/v1/checkout");
    expect(initOf(fetchMock)).toMatchObject({ method: "POST", cache: "no-store" });
    expect(headersOf(fetchMock)["x-cart-token"]).toBe(TOKEN);
    expect(session).toEqual(SESSION);
  });

  it("applies the contract's defaults and lower-cases the email", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(SESSION, 201));
    vi.stubGlobal("fetch", fetchMock);

    await startCheckout(VALID);

    const body: unknown = JSON.parse(String(initOf(fetchMock).body));
    // Lower-cased at the boundary so the citext column and the application
    // agree on identity — done once, in the schema, not per call site.
    expect(body).toMatchObject({
      email: "ada@example.com",
      billingAddress: null,
      vatNumber: null,
      locale: "es",
    });
  });

  it("leaves `traffic` out when there is none, so an API older than NX-20 still accepts the body", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(SESSION, 201));
    vi.stubGlobal("fetch", fetchMock);

    await startCheckout(VALID);

    const body = JSON.parse(String(initOf(fetchMock).body)) as Record<string, unknown>;
    expect("traffic" in body).toBe(false);
  });

  it("sends `traffic` when the visit has a source", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(SESSION, 201));
    vi.stubGlobal("fetch", fetchMock);

    await startCheckout({ ...VALID, traffic: { utmSource: "tiktok" } });

    const body = JSON.parse(String(initOf(fetchMock).body)) as Record<string, unknown>;
    expect(body["traffic"]).toMatchObject({ utmSource: "tiktok", referrerHost: null });
  });

  it("carries NO amount of any kind", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(SESSION, 201));
    vi.stubGlobal("fetch", fetchMock);

    await startCheckout(VALID);

    const body = String(initOf(fetchMock).body);
    // The grand total is recomputed server-side from live variants. A
    // client-supplied total is the number one vulnerability in custom checkouts,
    // and the DTO cannot express one.
    for (const forbidden of ["total", "amount", "price", "currency"]) {
      expect(body).not.toContain(forbidden);
    }
  });

  it("sends the idempotency key so a double submit replays instead of charging twice", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(SESSION, 201));
    vi.stubGlobal("fetch", fetchMock);

    await startCheckout(VALID, { idempotencyKey: "attempt-1" });

    expect(headersOf(fetchMock)["Idempotency-Key"]).toBe("attempt-1");
  });

  it("omits the header entirely when no key is supplied", async () => {
    // The API treats the key as optional; a header present with an empty value
    // is a different request from one with no header at all.
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(SESSION, 201));
    vi.stubGlobal("fetch", fetchMock);

    await startCheckout(VALID);

    expect(headersOf(fetchMock)).not.toHaveProperty("Idempotency-Key");
  });

  it("REJECTS an address missing the keys that must be explicitly null", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(SESSION, 201));
    vi.stubGlobal("fetch", fetchMock);

    const partial: Record<string, unknown> = { ...ADDRESS };
    delete partial.company;
    delete partial.line2;

    // The compiler already rejects this shape; the cast reaches the RUNTIME
    // guard, which is what protects a checkout form whose values arrive as
    // unvalidated strings from the DOM.
    const input = { ...VALID, shippingAddress: partial } as unknown as Parameters<
      typeof startCheckout
    >[0];

    await expect(startCheckout(input)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces a stock conflict as a typed error the cart page can act on", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(
          {
            error: {
              code: "OUT_OF_STOCK",
              message: "NX-CRE-300 is out of stock",
              requestId: "req-7",
              timestamp: "2026-07-20T10:00:00.000Z",
            },
          },
          409,
        ),
      ),
    );

    const error = await startCheckout(VALID).catch((thrown: unknown) => thrown);

    expect(error).toMatchObject({ status: 409, code: "OUT_OF_STOCK" });
  });

  it("mints a distinct idempotency key per attempt", () => {
    expect(newIdempotencyKey()).not.toBe(newIdempotencyKey());
  });

  describe("a WebView missing crypto.randomUUID", () => {
    // `checkout-form.tsx` calls this in its render body, not inside an
    // effect — an unguarded throw here would hit React's error boundary, so
    // every rung of the fallback must actually work, not just exist.
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("falls back to getRandomValues and still mints a valid-shaped, distinct key", () => {
      vi.stubGlobal("crypto", { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) });

      const a = newIdempotencyKey();
      const b = newIdempotencyKey();

      expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(a).not.toBe(b);
    });

    it("falls back further to a Math.random()-based key when crypto is entirely absent", () => {
      vi.stubGlobal("crypto", undefined);

      const a = newIdempotencyKey();
      const b = newIdempotencyKey();

      expect(a).not.toBe(b);
      expect(a.length).toBeGreaterThan(0);
    });
  });
});
