import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const notFound = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});
vi.mock("next/navigation", () => ({ notFound: () => notFound() }));

vi.mock("@/lib/api", async () => {
  const httpModule = await import("@/lib/api/http");
  return {
    visitPartnerLink: vi.fn(),
    isApiError: httpModule.isApiError,
    ApiError: httpModule.ApiError,
  };
});

vi.mock("@/lib/referral/referral-cookie", () => ({
  REFERRAL_DISCOUNT_COOKIE: "nexum_ref_discount",
  referralCookieAttributes: () => ({
    httpOnly: false,
    secure: false,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 30 * 24 * 60 * 60,
  }),
}));

import { ApiError } from "@/lib/api/http";
import * as api from "@/lib/api";
import { GET } from "./route";

function request(pathname: string): NextRequest {
  return new NextRequest(`http://localhost${pathname}`);
}

function params(locale: string, partnerSlug: string) {
  return { params: Promise.resolve({ locale, partnerSlug }) };
}

describe("GET /[locale]/[partnerSlug]", () => {
  beforeEach(() => {
    notFound.mockClear();
    vi.mocked(api.visitPartnerLink).mockReset();
    process.env.NEXT_PUBLIC_SITE_URL = "https://nexumlabs.eu";
  });

  it("redirects home and sets the referral cookie when a code is returned", async () => {
    vi.mocked(api.visitPartnerLink).mockResolvedValue({ discountCode: "AMIGO10" });

    const res = await GET(request("/ana-recovers"), params("en", "ana-recovers"));

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://nexumlabs.eu/");
    expect(res.cookies.get("nexum_ref_discount")?.value).toBe("AMIGO10");
  });

  it("redirects home WITHOUT a cookie when the affiliate has no live code", async () => {
    vi.mocked(api.visitPartnerLink).mockResolvedValue({ discountCode: null });

    const res = await GET(request("/ana-recovers"), params("en", "ana-recovers"));

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://nexumlabs.eu/");
    expect(res.cookies.get("nexum_ref_discount")).toBeUndefined();
  });

  it("redirects to the locale-prefixed home for a non-default locale", async () => {
    vi.mocked(api.visitPartnerLink).mockResolvedValue({ discountCode: null });

    const res = await GET(request("/es/ana-recovers"), params("es", "ana-recovers"));

    // `/es/`, trailing slash included — `localePathname`'s own tested shape
    // for the root path under a non-default locale.
    expect(res.headers.get("location")).toBe("https://nexumlabs.eu/es/");
  });

  it("NEVER builds the redirect from the request's own URL — the exact live bug this pins", async () => {
    // In production this resolved to the container's own bind address
    // (`https://0.0.0.0:3000/`) rather than the public domain — a request
    // whose own URL is something else entirely must not leak into the
    // redirect target.
    vi.mocked(api.visitPartnerLink).mockResolvedValue({ discountCode: null });

    const res = await GET(
      new NextRequest("http://0.0.0.0:3000/ana-recovers"),
      params("en", "ana-recovers"),
    );

    expect(res.headers.get("location")).toBe("https://nexumlabs.eu/");
  });

  it("calls notFound() for an unknown or retired slug, and sets no cookie", async () => {
    vi.mocked(api.visitPartnerLink).mockRejectedValue(new ApiError(404, { code: "NOT_FOUND", message: "Link not found", requestId: "req-1" }));

    await expect(GET(request("/no-such-link"), params("en", "no-such-link"))).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it("degrades to a plain redirect home, not notFound(), on a non-404 API failure", async () => {
    vi.mocked(api.visitPartnerLink).mockRejectedValue(
      new ApiError(500, { code: "INTERNAL_ERROR", message: "boom", requestId: "req-2" }),
    );

    const res = await GET(request("/ana-recovers"), params("en", "ana-recovers"));

    expect(notFound).not.toHaveBeenCalled();
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://nexumlabs.eu/");
    expect(res.cookies.get("nexum_ref_discount")).toBeUndefined();
  });

  it("degrades the same way for a network failure that never reached the API", async () => {
    vi.mocked(api.visitPartnerLink).mockRejectedValue(new TypeError("fetch failed"));

    const res = await GET(request("/ana-recovers"), params("en", "ana-recovers"));

    expect(notFound).not.toHaveBeenCalled();
    expect(res.status).toBe(307);
  });
});
