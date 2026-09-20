import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/http";
import { visitPartnerLink } from "@/lib/api/partner-links";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fetchDouble(): ReturnType<typeof vi.fn<typeof fetch>> {
  return vi.fn<typeof fetch>();
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = "https://api.test";
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("visitPartnerLink", () => {
  it("POSTs to the versioned partner-links visit route, encoding the slug", async () => {
    const fetchMock = fetchDouble().mockResolvedValue(jsonResponse({ discountCode: "AMIGO10" }));
    vi.stubGlobal("fetch", fetchMock);

    await visitPartnerLink("ana recovers");

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://api.test/v1/partner-links/ana%20recovers/visit");
    expect(init).toMatchObject({ method: "POST", cache: "no-store" });
  });

  it("returns the live discount code", async () => {
    vi.stubGlobal(
      "fetch",
      fetchDouble().mockResolvedValue(jsonResponse({ discountCode: "AMIGO10" })),
    );

    const result = await visitPartnerLink("ana-recovers");

    expect(result).toEqual({ discountCode: "AMIGO10" });
  });

  it("returns a null code as a legitimate outcome, not a failure", async () => {
    vi.stubGlobal("fetch", fetchDouble().mockResolvedValue(jsonResponse({ discountCode: null })));

    const result = await visitPartnerLink("ana-recovers");

    expect(result).toEqual({ discountCode: null });
  });

  it("throws a typed ApiError the caller can check isNotFound on, for an unknown slug", async () => {
    vi.stubGlobal(
      "fetch",
      fetchDouble().mockResolvedValue(
        jsonResponse(
          {
            error: {
              code: "NOT_FOUND",
              message: "Link not found",
              requestId: "req-1",
              timestamp: "2026-07-20T10:00:00.000Z",
            },
          },
          404,
        ),
      ),
    );

    await expect(visitPartnerLink("no-such-link")).rejects.toSatisfy(
      (error: unknown) => error instanceof ApiError && error.isNotFound,
    );
  });

  it("rejects a success body that is not the contract's response", async () => {
    vi.stubGlobal("fetch", fetchDouble().mockResolvedValue(jsonResponse({ code: "AMIGO10" })));

    await expect(visitPartnerLink("ana-recovers")).rejects.toThrow();
  });
});
