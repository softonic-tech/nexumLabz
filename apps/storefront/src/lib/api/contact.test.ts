import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/http";
import { sendContactMessage } from "@/lib/api/contact";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * A `fetch` double that knows it is a `fetch`.
 *
 * `vi.fn()` on its own is `Mock<(...args: any[]) => any>`, which makes
 * `mock.calls[0]` an `any[]` — so the url, the init and the request body this
 * file asserts against were all unchecked `any` values. Typing the mock as
 * `typeof fetch` means the recorded arguments carry the real signature, and a
 * client that started calling `fetch` differently would fail here rather than
 * quietly satisfy an assertion made against `any`.
 */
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
  email: "ana@example.com",
  message: "¿Tenéis COA del lote 24-A?",
} as const;

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = "https://api.test";
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("sendContactMessage", () => {
  it("POSTs to the API DIRECTLY, not through a Next route handler", async () => {
    // Proxying would collapse the API's per-IP contact throttle (5 per 15 min)
    // into one site-wide bucket: `extractClientIp` reads `req.ip` and
    // deliberately does not trust X-Forwarded-For, so every proxied submission
    // would share the storefront container's address.
    const fetchMock = fetchDouble().mockResolvedValue(jsonResponse({ sent: true }));
    vi.stubGlobal("fetch", fetchMock);

    await sendContactMessage(SUBMISSION);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://api.test/v1/contact");
    expect(init).toMatchObject({ method: "POST", cache: "no-store" });
  });

  it("sends an EXPLICIT null turnstileToken rather than omitting the key", async () => {
    // An absent captcha field is indistinguishable, in a log or a review, from a
    // client that forgot to send one. `null` is a client stating it has none.
    const fetchMock = fetchDouble().mockResolvedValue(jsonResponse({ sent: true }));
    vi.stubGlobal("fetch", fetchMock);

    await sendContactMessage(SUBMISSION);

    const body = requestBody(fetchMock);
    expect(body).toMatchObject({ turnstileToken: null });
  });

  it("defaults the locale to Spanish, the store's default", async () => {
    const fetchMock = fetchDouble().mockResolvedValue(jsonResponse({ sent: true }));
    vi.stubGlobal("fetch", fetchMock);

    await sendContactMessage(SUBMISSION);

    const body = requestBody(fetchMock);
    expect(body).toMatchObject({ locale: "es" });
  });

  it("carries the caller's locale, which drives the acknowledgement language", async () => {
    const fetchMock = fetchDouble().mockResolvedValue(jsonResponse({ sent: true }));
    vi.stubGlobal("fetch", fetchMock);

    await sendContactMessage({ ...SUBMISSION, locale: "en" });

    const body = requestBody(fetchMock);
    expect(body).toMatchObject({ locale: "en" });
  });

  it("rejects a malformed submission BEFORE spending a rate-limited attempt", async () => {
    const fetchMock = fetchDouble();
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendContactMessage({ ...SUBMISSION, email: "not-an-email" })).rejects.toThrow();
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

    await expect(sendContactMessage(SUBMISSION)).rejects.toSatisfy(
      (error: unknown) => error instanceof ApiError && error.code === "RATE_LIMITED",
    );
  });

  it("rejects a success body that is not the contract's response", async () => {
    // `sent: false` is not in the contract — the endpoint promises acceptance or
    // an error, never a quiet "no".
    vi.stubGlobal("fetch", fetchDouble().mockResolvedValue(jsonResponse({ sent: false })));

    await expect(sendContactMessage(SUBMISSION)).rejects.toThrow();
  });
});
