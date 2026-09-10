import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "./http";
import {
  registerCustomer,
  requestLoginCode,
  resendVerificationEmail,
  verifyEmailToken,
  verifyLoginCode,
} from "./auth";

/**
 * The PUBLIC half of the auth client.
 *
 * The property under test is where these requests GO. They must reach the API
 * directly, because none of them can return a token and the narrow rule that
 * earns a route handler is "it handles token material". A test that only
 * checked the body would not notice a proxy being added.
 *
 * The contact form avoids a proxy for a DIFFERENT reason that does not apply
 * here: `/v1/contact` is guarded by `ThrottleGuard`, which keys on the socket
 * address. The auth routes have no socket-keyed guard at all, and their budgets
 * are keyed on the email in the body.
 */

function accepted(): Response {
  return new Response(JSON.stringify({ status: "accepted" }), {
    status: 202,
    headers: { "content-type": "application/json" },
  });
}

function envelope(status: number, code: string): Response {
  return new Response(
    JSON.stringify({
      // `errorEnvelopeSchema` is `.strict()` and REQUIRES `timestamp`; without
      // it the parse fails, `ApiError.code` is null, and the assertion below
      // fails for a reason that has nothing to do with the code under test.
      error: {
        code,
        message: "Too many requests",
        requestId: "req-1",
        timestamp: "2026-09-10T10:00:00.000Z",
      },
    }),
    { status, headers: { "content-type": "application/json" } },
  );
}

const VALID = {
  email: "ana@example.test",
  password: "una-frase-larga-y-segura",
  firstName: "Ana",
  lastName: "Ruiz",
  preferredLocale: "es",
  turnstileToken: "turnstile-not-configured",
  marketingConsent: false,
} as const;

let fetchMock: ReturnType<typeof vi.fn>;

describe("the public auth client", () => {
  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(accepted());
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("registers against the API ITSELF, not a storefront route handler", async () => {
    await registerCustomer(VALID);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.test/v1/auth/register");
    expect(url).not.toContain("/api/auth/");
    expect(init.method).toBe("POST");
  });

  it("sends every field the contract requires, and nothing else", async () => {
    await registerCustomer(VALID);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body: unknown = JSON.parse(String(init.body));
    expect(body).toEqual({
      email: "ana@example.test",
      password: "una-frase-larga-y-segura",
      firstName: "Ana",
      lastName: "Ruiz",
      preferredLocale: "es",
      turnstileToken: "turnstile-not-configured",
      marketingConsent: false,
    });
  });

  it("REFUSES a too-short password locally, spending no rate-limit budget", async () => {
    await expect(registerCustomer({ ...VALID, password: "short" })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses an EMPTY turnstile token rather than 400ing at the API", async () => {
    // `registerRequestSchema` is `z.string().min(1)`. This is the failure mode
    // `UNCONFIGURED_TURNSTILE_TOKEN` exists to prevent; the local parse makes it
    // loud instead of a mystery 400.
    await expect(registerCustomer({ ...VALID, turnstileToken: "" })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws a typed ApiError carrying the closed code on a rate limit", async () => {
    // A fresh Response per call: a `Response` body can be read ONCE, so reusing
    // one instance would leave the second attempt unable to parse the envelope
    // and reporting `code: null` for a reason that has nothing to do with the API.
    fetchMock.mockImplementation(() => Promise.resolve(envelope(429, "RATE_LIMITED")));

    await expect(registerCustomer(VALID)).rejects.toBeInstanceOf(ApiError);
    await expect(registerCustomer(VALID)).rejects.toMatchObject({
      code: "RATE_LIMITED",
      status: 429,
    });
  });

  it("POSTs the verification token — never a redeeming GET", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ status: "accepted" }), { status: 200 })),
    );

    await verifyEmailToken("tok-123");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.test/v1/auth/verify-email");
    // A GET would be spent by a mail scanner's prefetch before the recipient
    // ever clicked, on a single-use token.
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ token: "tok-123" });
  });

  it("resends verification against the API directly too", async () => {
    await resendVerificationEmail({
      email: "ana@example.test",
      turnstileToken: "turnstile-not-configured",
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.test/v1/auth/resend-verification");
    expect(JSON.parse(String(init.body))).toEqual({
      email: "ana@example.test",
      turnstileToken: "turnstile-not-configured",
    });
  });

  it("parses the neutral acknowledgement rather than trusting the body", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ status: "created", customerId: "c-1" }), {
          status: 202,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    // A response that leaked whether the account was new would not match the
    // contract, and must fail here rather than reach a component that could
    // render the difference.
    await expect(registerCustomer(VALID)).rejects.toThrow();
  });
});

/**
 * EMAILED SIGN-IN CODES — the two legs, and why they go to different places.
 *
 * The REQUEST leg carries no token material, so it goes straight to the API for
 * exactly the reason registration does: only token material earns a route
 * handler. (Not throttling — this endpoint has no socket-keyed guard, and its
 * budget is keyed on the email in the body.)
 *
 * The VERIFY leg returns the token pair, so it is server-only and is called from
 * the BFF route handler — never from a component.
 */
describe("the emailed sign-in code client", () => {
  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(accepted());
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("requests a code from the API ITSELF, not a storefront route handler", async () => {
    await requestLoginCode({
      email: "ana@example.test",
      turnstileToken: "turnstile-not-configured",
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.test/v1/auth/login-code/request");
    expect(url).not.toContain("/api/auth/");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      email: "ana@example.test",
      turnstileToken: "turnstile-not-configured",
    });
  });

  it("refuses an EMPTY turnstile token rather than 400ing at the API", async () => {
    // `requestLoginCodeSchema` is `z.string().min(1)`; this route sends mail to
    // an address the caller names, so the captcha is not optional.
    await expect(
      requestLoginCode({ email: "ana@example.test", turnstileToken: "" }),
    ).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("parses the NEUTRAL acknowledgement rather than trusting the body", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ status: "accepted", accountExists: true }), {
          status: 202,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    // A response that leaked whether the address had an account would rebuild
    // the oracle the identical 202 exists to remove. It must fail HERE, at the
    // boundary, rather than reach a component that could render the difference.
    await expect(
      requestLoginCode({ email: "ana@example.test", turnstileToken: "tok" }),
    ).rejects.toThrow();
  });

  it("surfaces a rate limit as a typed ApiError on the closed code", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(envelope(429, "RATE_LIMITED")));

    await expect(
      requestLoginCode({ email: "ana@example.test", turnstileToken: "tok" }),
    ).rejects.toBeInstanceOf(ApiError);
  });

  it("redeems a code against the API's login-code endpoint", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ requiresTwoFactor: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    const result = await verifyLoginCode({ email: "ana@example.test", loginCode: "123456" });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.test/v1/auth/login-code/verify");
    // THE FIELD IS `loginCode`, NEVER `code`: `totpCode` is a second six-digit
    // field in the same body, and the two are not interchangeable.
    expect(JSON.parse(String(init.body))).toEqual({
      email: "ana@example.test",
      loginCode: "123456",
    });
    expect(result).toEqual({ requiresTwoFactor: true });
  });

  it("re-sends the SAME code alongside a TOTP on the second leg", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ requiresTwoFactor: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    await verifyLoginCode({
      email: "ana@example.test",
      loginCode: "123456",
      totpCode: "654321",
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      email: "ana@example.test",
      loginCode: "123456",
      totpCode: "654321",
    });
  });

  it("PARSES the login result rather than asserting it, tokens included", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ requiresTwoFactor: false, customer: { id: "c-1" } }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );

    // A success body with no token pair is not a session. Failing here beats
    // writing a sealed cookie around fields that were never present.
    await expect(
      verifyLoginCode({ email: "ana@example.test", loginCode: "123456" }),
    ).rejects.toThrow();
  });
});
