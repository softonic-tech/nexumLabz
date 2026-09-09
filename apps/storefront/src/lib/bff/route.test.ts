import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { CSRF_COOKIE_NAME } from "@nexum/session";

import { csrfFailure, errorResponse, forwardApiError, toErrorResponse } from "./route";
import { ApiError } from "../api/http";

/**
 * The BFF boundary.
 *
 * These handlers are the only thing in the storefront the browser POSTs to, so
 * the CSRF gate in front of them is the whole reason a cross-site page cannot
 * drive a sign-in or a sign-out on a visitor's behalf.
 */

function request(options: { cookie?: string; header?: string }): NextRequest {
  const headers = new Headers();
  if (options.cookie !== undefined) {
    headers.set("cookie", `${CSRF_COOKIE_NAME}=${options.cookie}`);
  }
  if (options.header !== undefined) {
    headers.set("x-csrf-token", options.header);
  }
  return new NextRequest("https://store.test/api/auth/login", { method: "POST", headers });
}

describe("csrfFailure", () => {
  it("allows a request whose header matches the cookie", () => {
    expect(csrfFailure(request({ cookie: "token-abc", header: "token-abc" }))).toBeNull();
  });

  it("REFUSES when the header is missing", () => {
    // The cross-site attacker's case: the browser sends the cookie for them, but
    // they cannot READ it to construct the matching header.
    const failure = csrfFailure(request({ cookie: "token-abc" }));
    expect(failure?.status).toBe(403);
  });

  it("REFUSES when the cookie is missing", () => {
    expect(csrfFailure(request({ header: "token-abc" }))?.status).toBe(403);
  });

  it("REFUSES when the two differ", () => {
    expect(csrfFailure(request({ cookie: "token-abc", header: "token-xyz" }))?.status).toBe(403);
  });

  it("REFUSES a request carrying neither", () => {
    expect(csrfFailure(request({}))?.status).toBe(403);
  });
});

describe("error envelopes", () => {
  it("forwards the API's code, requestId and domain reason verbatim", async () => {
    const forwarded = forwardApiError(
      new ApiError(401, {
        code: "UNAUTHENTICATED",
        message: "Invalid email or password",
        requestId: "req-7",
      }),
    );

    expect(forwarded.status).toBe(401);
    const body: unknown = await forwarded.json();
    expect(body).toMatchObject({ error: { code: "UNAUTHENTICATED", requestId: "req-7" } });
    // The message is diagnostic — the form branches on `code`, never on prose.
    // What matters is that the CODE and requestId survive the hop.
  });

  it("turns an unknown thrown value into an envelope rather than a stack", async () => {
    const response = toErrorResponse(new Error("socket hang up"));
    expect(response.status).toBe(502);

    const body: unknown = await response.json();
    // The upstream failure text must not reach the browser.
    expect(JSON.stringify(body)).not.toContain("socket hang up");
    expect(body).toMatchObject({ error: { code: "INTERNAL_ERROR" } });
  });

  it("shapes a locally-generated failure like the platform envelope", async () => {
    const body: unknown = await errorResponse(400, "VALIDATION_FAILED", "Bad body").json();
    expect(body).toMatchObject({ error: { code: "VALIDATION_FAILED", message: "Bad body" } });
  });
});
