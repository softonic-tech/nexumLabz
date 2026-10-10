import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "./http";
import { fetchCoaPdf, productCoaFileHref, productCoaHref } from "./coa";

/**
 * The two certificate URLs the product page uses: the STABLE 302 link (a new
 * tab, a download, the no-JS fallback) and the BYTES the in-page viewer
 * fetches. The first is pinned by the product-specs suite; the second is here.
 */

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]); // "%PDF-"

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("productCoaHref", () => {
  it("is the API's stable redirect on the PUBLIC origin", () => {
    expect(productCoaHref("bpc-157")).toBe("https://api.test/v1/products/bpc-157/coa");
  });
});

describe("productCoaFileHref", () => {
  it("is the bytes route on the PUBLIC origin", () => {
    expect(productCoaFileHref("bpc-157")).toBe("https://api.test/v1/products/bpc-157/coa/file");
  });
});

describe("fetchCoaPdf", () => {
  it("GETs the given file route with no credentials and returns the bytes", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(PDF, { status: 200, headers: { "content-type": "application/pdf" } }),
    );

    const bytes = await fetchCoaPdf("https://api.test/v1/products/bpc-157/coa/file");

    expect(Array.from(bytes)).toEqual(Array.from(PDF));
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe("https://api.test/v1/products/bpc-157/coa/file");
    expect(init?.method).toBe("GET");
    expect(init?.credentials).toBe("omit");
  });

  it("passes the abort signal through", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(PDF, { status: 200, headers: { "content-type": "application/pdf" } }),
    );
    const controller = new AbortController();

    await fetchCoaPdf("https://api.test/v1/products/bpc-157/coa/file", controller.signal);

    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(controller.signal);
  });

  it("throws a typed ApiError carrying the envelope on a 404", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            code: "NOT_FOUND",
            message: "Certificate of analysis not found",
            requestId: "req-1",
            timestamp: "2026-09-24T10:00:00.000Z",
          },
        }),
        { status: 404, headers: { "content-type": "application/json" } },
      ),
    );

    const error = await fetchCoaPdf("https://api.test/v1/products/bpc-157/coa/file").catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("refuses a 2xx that is not a PDF instead of handing it to the parser", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("<html>proxy</html>", { status: 200, headers: { "content-type": "text/html" } }),
    );

    await expect(fetchCoaPdf("https://api.test/v1/products/bpc-157/coa/file")).rejects.toBeInstanceOf(ApiError);
  });
});
