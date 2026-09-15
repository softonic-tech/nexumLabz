import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/http";
import { submitAffiliateApplication } from "@/lib/api/affiliate";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fetchDouble(): ReturnType<typeof vi.fn<typeof fetch>> {
  return vi.fn<typeof fetch>();
}

/** The JSON body of the nth recorded request, as `unknown`. */
function requestBody(mock: ReturnType<typeof fetchDouble>, call = 0): unknown {
  const init = mock.mock.calls[call]?.[1];
  return JSON.parse(String(init?.body));
}

const SUBMISSION = {
  name: "Ana",
  country: "ES",
  socialHandle: "@ana.recovers",
  email: "ana@example.com",
} as const;

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = "https://api.test";
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("submitAffiliateApplication", () => {
  it("POSTs to the API DIRECTLY, not through a Next route handler", async () => {
    // Same reasoning `sendContactMessage`'s identical test gives: proxying
    // would collapse the API's per-IP throttle into one site-wide bucket.
    const fetchMock = fetchDouble().mockResolvedValue(jsonResponse({ received: true }));
    vi.stubGlobal("fetch", fetchMock);

    await submitAffiliateApplication(SUBMISSION);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://api.test/v1/affiliates/apply");
    expect(init).toMatchObject({ method: "POST", cache: "no-store" });
  });

  it("sends an EXPLICIT null turnstileToken rather than omitting the key", async () => {
    const fetchMock = fetchDouble().mockResolvedValue(jsonResponse({ received: true }));
    vi.stubGlobal("fetch", fetchMock);

    await submitAffiliateApplication(SUBMISSION);

    const body = requestBody(fetchMock);
    expect(body).toMatchObject({ turnstileToken: null });
  });

  it("defaults the locale to Spanish, the store's default", async () => {
    const fetchMock = fetchDouble().mockResolvedValue(jsonResponse({ received: true }));
    vi.stubGlobal("fetch", fetchMock);

    await submitAffiliateApplication(SUBMISSION);

    const body = requestBody(fetchMock);
    expect(body).toMatchObject({ locale: "es" });
  });

  it("carries the caller's locale, which drives the acknowledgement language", async () => {
    const fetchMock = fetchDouble().mockResolvedValue(jsonResponse({ received: true }));
    vi.stubGlobal("fetch", fetchMock);

    await submitAffiliateApplication({ ...SUBMISSION, locale: "en" });

    const body = requestBody(fetchMock);
    expect(body).toMatchObject({ locale: "en" });
  });

  it("rejects a malformed submission BEFORE spending a rate-limited attempt", async () => {
    const fetchMock = fetchDouble();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      submitAffiliateApplication({ ...SUBMISSION, email: "not-an-email" }),
    ).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a country that is not an uppercase ISO-3166-1 alpha-2 code", async () => {
    const fetchMock = fetchDouble();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      submitAffiliateApplication({ ...SUBMISSION, country: "spain" }),
    ).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces RATE_LIMITED as a typed code, not as a generic failure", async () => {
    vi.stubGlobal(
      "fetch",
      fetchDouble().mockResolvedValue(
        jsonResponse(
          {
            error: {
              code: "RATE_LIMITED",
              message: "Too many requests",
              requestId: "req-9",
              timestamp: "2026-07-20T10:00:00.000Z",
            },
          },
          429,
        ),
      ),
    );

    await expect(submitAffiliateApplication(SUBMISSION)).rejects.toSatisfy(
      (error: unknown) => error instanceof ApiError && error.code === "RATE_LIMITED",
    );
  });

  it("rejects a success body that is not the contract's response", async () => {
    vi.stubGlobal("fetch", fetchDouble().mockResolvedValue(jsonResponse({ received: false })));

    await expect(submitAffiliateApplication(SUBMISSION)).rejects.toThrow();
  });
});
