/**
 * @vitest-environment node
 *
 * Route handlers ARE server code, so node is the honest environment for them.
 * It is also required: `lib/session/server.ts` throws when `window` is defined,
 * which is the guard that keeps SESSION_SECRET out of a client bundle. jsdom
 * defines `window`, so the project default would trip that guard — the right
 * response is to test server code in a server environment, not to weaken the
 * guard to accommodate a test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * The emailed-code sign-in BFF handler.
 *
 * WHY THIS LEG HAS A ROUTE HANDLER AND THE REQUEST LEG DOES NOT: this one
 * returns the token pair, whose contract says it "must never be forwarded to a
 * browser". The property under test above all others is therefore the same one
 * `/api/auth/login` has — THE TOKENS MUST NOT APPEAR IN THE RESPONSE BODY. A
 * regression would break no feature, which is exactly why it needs a test.
 */

const SECRET = "test-secret-that-is-at-least-32-chars-long";
const COOKIE = "nexum_session";
const API = "http://api.internal:3000";

interface StoredCookie {
  readonly value: string;
  readonly options: unknown;
}

const store = new Map<string, StoredCookie>();

vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => {
        const entry = store.get(name);
        return entry === undefined ? undefined : { name, value: entry.value };
      },
      set: (name: string, value: string, options: unknown) => {
        store.set(name, { value, options });
      },
    }),
}));

const { POST } = await import("./route");

const CUSTOMER = {
  id: "22222222-2222-4222-8222-222222222222",
  email: "customer@example.com",
  emailVerifiedAt: "2026-07-01T10:00:00.000Z",
  firstName: "Ana",
  lastName: "Ruiz",
  phone: null,
  role: "CUSTOMER",
  preferredLocale: "es",
  twoFactorEnabled: false,
  anonymisedAt: null,
  createdAt: "2026-07-01T10:00:00.000Z",
  updatedAt: "2026-07-01T10:00:00.000Z",
} as const;

const TOKENS = {
  accessToken: "the-access-token",
  accessTokenExpiresAt: "2099-01-01T00:00:00.000Z",
  refreshToken: "the-refresh-token",
  refreshTokenExpiresAt: "2099-02-01T00:00:00.000Z",
  sessionId: "11111111-1111-4111-8111-111111111111",
} as const;

const CSRF = "csrf-token-value";

function buildRequest(body: unknown, options: { csrf?: boolean } = {}): NextRequest {
  const headers = new Headers({ "content-type": "application/json" });
  if (options.csrf !== false) {
    headers.set("x-csrf-token", CSRF);
    headers.set("cookie", `nexum_csrf=${CSRF}`);
  }

  return new NextRequest(new URL("http://localhost:3000/api/auth/otp/verify"), {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

function apiResponds(body: unknown, status = 200): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn().mockImplementation(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
    ),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const VALID = { email: "customer@example.com", loginCode: "123456" } as const;

beforeEach(() => {
  store.clear();
  vi.stubEnv("API_INTERNAL_URL", API);
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("SESSION_COOKIE_NAME", COOKIE);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/auth/otp/verify", () => {
  it("redeems the code against the API's own login-code endpoint", async () => {
    const fetchMock = apiResponds({ customer: CUSTOMER, requiresTwoFactor: false, tokens: TOKENS });

    await POST(buildRequest(VALID));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API}/v1/auth/login-code/verify`);
    expect(JSON.parse(String(init.body))).toEqual({
      email: "customer@example.com",
      // THE FIELD IS `loginCode`, NEVER `code` — `totpCode` is a different
      // six-digit field in the same body.
      loginCode: "123456",
    });
  });

  it("sets a sealed session cookie on success", async () => {
    apiResponds({ customer: CUSTOMER, requiresTwoFactor: false, tokens: TOKENS });

    const response = await POST(buildRequest(VALID));

    expect(response.status).toBe(200);
    expect(store.get(COOKIE)?.value).toBeTruthy();
  });

  it("NEVER puts token material in the response body", async () => {
    apiResponds({ customer: CUSTOMER, requiresTwoFactor: false, tokens: TOKENS });

    const raw = await (await POST(buildRequest(VALID))).text();

    expect(raw).not.toContain(TOKENS.accessToken);
    expect(raw).not.toContain(TOKENS.refreshToken);
    expect(JSON.parse(raw)).toEqual({ requiresTwoFactor: false, customer: CUSTOMER });
  });

  it("stores the cookie ENCRYPTED, not as readable JSON", async () => {
    apiResponds({ customer: CUSTOMER, requiresTwoFactor: false, tokens: TOKENS });

    await POST(buildRequest(VALID));

    const cookie = store.get(COOKIE)?.value ?? "";
    expect(cookie).not.toContain(TOKENS.refreshToken);
    expect(cookie.startsWith("v1.")).toBe(true);
  });

  it("creates NO session on the two-factor leg", async () => {
    apiResponds({ requiresTwoFactor: true });

    const response = await POST(buildRequest(VALID));

    expect(await response.json()).toEqual({ requiresTwoFactor: true });
    // A mailed code alone is not authentication once TOTP is enrolled.
    expect(store.has(COOKIE)).toBe(false);
  });

  it("forwards the SAME code alongside the TOTP on the second leg", async () => {
    // The API is stateless between the legs: it deliberately does NOT consume
    // the code on the challenge, so the client re-posts it with the TOTP.
    const fetchMock = apiResponds({
      customer: CUSTOMER,
      requiresTwoFactor: false,
      tokens: TOKENS,
    });

    await POST(buildRequest({ ...VALID, totpCode: "654321" }));

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      email: "customer@example.com",
      loginCode: "123456",
      totpCode: "654321",
    });
  });

  it("rejects a request with no CSRF pair and never calls the API", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(buildRequest(VALID, { csrf: false }));

    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.has(COOKIE)).toBe(false);
  });

  it("rejects a code that is not six digits without spending an API attempt", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    expect((await POST(buildRequest({ ...VALID, loginCode: "12345" }))).status).toBe(400);
    expect((await POST(buildRequest({ ...VALID, loginCode: "abcdef" }))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an unknown field rather than forwarding it", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    // `.strict()`: a smuggled `password` or `role` must not reach the API.
    const response = await POST(buildRequest({ ...VALID, role: "ADMIN" }));

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards a rejected code as the closed code, creating no session", async () => {
    apiResponds(
      {
        error: {
          code: "UNAUTHENTICATED",
          message: "Invalid credentials.",
          requestId: "req-9",
          timestamp: "2026-09-10T12:00:00.000Z",
        },
      },
      401,
    );

    const response = await POST(buildRequest(VALID));
    const body: unknown = await response.json();

    expect(response.status).toBe(401);
    expect(body).toMatchObject({ error: { code: "UNAUTHENTICATED" } });
    expect(store.has(COOKIE)).toBe(false);
  });

  it("returns a 400 for a malformed JSON body", async () => {
    const request = new NextRequest(new URL("http://localhost:3000/api/auth/otp/verify"), {
      method: "POST",
      headers: new Headers({
        "content-type": "application/json",
        "x-csrf-token": CSRF,
        cookie: `nexum_csrf=${CSRF}`,
      }),
      body: "{not json",
    });

    expect((await POST(request)).status).toBe(400);
  });
});
