import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { discountFailureReasonSchema } from "@nexum/contracts";

import { ApiError, apiOrigin, apiRequest, apiUrl, isApiError } from "@/lib/api/http";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

const okSchema = z.object({ ok: z.boolean() }).strict();

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = "https://api.test";
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.NEXT_PUBLIC_API_URL;
  delete process.env.API_INTERNAL_URL;
});

describe("apiOrigin", () => {
  it("uses the public origin in a browser", () => {
    process.env.API_INTERNAL_URL = "http://api.internal:3333";

    // jsdom defines `window`, so this is the browser branch. The internal URL is
    // not even visible to a real bundle — only NEXT_PUBLIC_* is inlined.
    expect(apiOrigin()).toBe("https://api.test");
  });

  it("PREFERS the internal origin on the server", () => {
    // A server component reaching the API through the public edge is a pointless
    // round trip out of our own network and back.
    vi.stubGlobal("window", undefined);
    process.env.API_INTERNAL_URL = "http://api.internal:3333";

    expect(apiOrigin()).toBe("http://api.internal:3333");
  });

  it("falls back to the public origin on the server when no internal one is set", () => {
    vi.stubGlobal("window", undefined);

    expect(apiOrigin()).toBe("https://api.test");
  });

  it("fails fast rather than defaulting to a guessed origin", () => {
    delete process.env.NEXT_PUBLIC_API_URL;

    expect(() => apiOrigin()).toThrow(/NEXT_PUBLIC_API_URL/);
  });
});

describe("apiUrl", () => {
  it("applies the version prefix the API sets globally", () => {
    expect(apiUrl("/products")).toBe("https://api.test/v1/products");
  });

  it("OMITS query parameters that are undefined or null", () => {
    // A `?category=undefined` reaches the API as the literal string and is
    // rejected by a `.strict()` schema — the request fails for a filter the
    // caller never asked for.
    expect(apiUrl("/products", { sort: "newest", category: undefined, search: null })).toBe(
      "https://api.test/v1/products?sort=newest",
    );
  });

  it("percent-encodes parameter values", () => {
    expect(apiUrl("/products", { search: "omega 3 & co" })).toBe(
      "https://api.test/v1/products?search=omega+3+%26+co",
    );
  });
});

describe("apiRequest", () => {
  it("parses the body rather than trusting it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ ok: true })));

    const { data } = await apiRequest({ path: "/thing", schema: okSchema });

    expect(data).toEqual({ ok: true });
  });

  it("REJECTS a body carrying an unexpected field", async () => {
    // The contracts schemas are `.strict()`; a silently dropped new field is a
    // shape change we want to hear about at the boundary, not in a component.
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ ok: true, extra: 1 })));

    await expect(apiRequest({ path: "/thing", schema: okSchema })).rejects.toThrow();
  });

  it("sends a JSON body with a content type, and none when there is no body", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    await apiRequest({ method: "POST", path: "/thing", schema: okSchema, body: { a: 1 } });
    await apiRequest({ path: "/thing", schema: okSchema });

    const withBody = fetchMock.mock.calls[0]?.[1];
    expect(withBody?.body).toBe('{"a":1}');
    expect(withBody?.headers).toMatchObject({ "Content-Type": "application/json" });
    expect(fetchMock.mock.calls[1]?.[1]?.headers).not.toMatchObject({
      "Content-Type": "application/json",
    });
  });

  it("passes ISR options through to Next, and omits them entirely when unset", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    await apiRequest({ path: "/thing", schema: okSchema, revalidate: 60, tags: ["products"] });
    await apiRequest({ path: "/thing", schema: okSchema, cache: "no-store" });

    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      next: { revalidate: 60, tags: ["products"] },
    });
    // Next throws if `cache: "no-store"` and `next.revalidate` are both present.
    expect(fetchMock.mock.calls[1]?.[1]).not.toHaveProperty("next");
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ cache: "no-store" });
  });

  it("exposes response headers, because the cart token only travels in one", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ ok: true }, 200, { "x-cart-token": "abc" })),
    );

    const { headers } = await apiRequest({ path: "/thing", schema: okSchema });

    expect(headers.get("x-cart-token")).toBe("abc");
  });

  it("turns the platform error envelope into a typed ApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(
          {
            error: {
              code: "VALIDATION_FAILED",
              message: "Unrecognized key(s) in object: 'status'",
              fields: [{ path: "status", message: "Unrecognized" }],
              requestId: "req-42",
              timestamp: "2026-07-20T10:00:00.000Z",
            },
          },
          400,
        ),
      ),
    );

    const error = await apiRequest({ path: "/products", schema: okSchema }).catch(
      (thrown: unknown) => thrown,
    );

    expect(isApiError(error)).toBe(true);
    // Callers branch on `code`: a message is human-facing prose free to change,
    // and a bare status cannot tell "coupon expired" from "card declined".
    expect(error).toMatchObject({
      status: 400,
      code: "VALIDATION_FAILED",
      requestId: "req-42",
      fields: [{ path: "status", message: "Unrecognized" }],
      // No `reason` on this envelope: null, so a caller can test it without
      // first asking whether the property exists.
      reason: null,
    });
  });

  /**
   * The coupon case, which `code` alone cannot express.
   *
   * Every discount refusal the API returns is a 400 VALIDATION_FAILED — "spend
   * EUR 10 more" and "that code expired" included. Branching on `code` can only
   * produce one sentence for both, and one of those two failures is fixable in
   * the cart while the other never is. `reason` is what makes them different
   * values here rather than different prose in a message nobody may render.
   */
  it("carries the envelope's domain reason so coupon failures are distinguishable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(
          {
            error: {
              code: "VALIDATION_FAILED",
              message: "Your basket does not meet the minimum for that discount code.",
              reason: "BELOW_MINIMUM",
              requestId: "req-43",
              timestamp: "2026-07-20T10:00:00.000Z",
            },
          },
          400,
        ),
      ),
    );

    const error = await apiRequest({ path: "/cart/discount", schema: okSchema }).catch(
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: "VALIDATION_FAILED", reason: "BELOW_MINIMUM" });
    // It is an identifier for a switch, not display text: a component maps it
    // through messages/{es,en}.json and never prints it.
    expect(
      discountFailureReasonSchema.safeParse(
        error instanceof ApiError ? error.reason : null,
      ).success,
    ).toBe(true);
  });

  it("carries a structured stock shortage, parsed through the contract", async () => {
    const shortage = { variantId: "20000000-0000-4000-8000-000000000002", availableQuantity: 3 };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(
          {
            error: {
              code: "OUT_OF_STOCK",
              message: "RETA: only 3 units are available",
              shortage,
              requestId: "req-44",
              timestamp: "2026-07-20T10:00:00.000Z",
            },
          },
          409,
        ),
      ),
    );

    const error = await apiRequest({ path: "/cart/packs", schema: okSchema }).catch(
      (thrown: unknown) => thrown,
    );

    expect(error).toMatchObject({ code: "OUT_OF_STOCK", shortage });
  });

  it("still raises a typed error when the body is NOT an envelope", async () => {
    // A CDN's HTML 502 or a connection that died mid-JSON. `code: null` is
    // itself information: this failure did not come from our exception filter.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>502</html>", { status: 502 })),
    );

    const error = await apiRequest({ path: "/thing", schema: okSchema }).catch(
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 502,
      code: null,
      requestId: null,
      fields: [],
      reason: null,
      shortage: null,
    });
    expect(String(error)).toContain("502");
  });

  it("flags 404 distinctly so callers can render 'not found' without string matching", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({}, 404)));

    const error = await apiRequest({ path: "/products/nope", schema: okSchema }).catch(
      (thrown: unknown) => thrown,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error instanceof ApiError && error.isNotFound).toBe(true);
  });
});
