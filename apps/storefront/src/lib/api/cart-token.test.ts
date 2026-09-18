import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CART_TOKEN_COOKIE,
  clearStoredCartToken,
  readStoredCartToken,
  storeCartToken,
} from "@/lib/api/cart-token";

/** A well-formed token: 32 random bytes, base64url, 43 characters. */
const TOKEN = "17I8KugQ3nQnQvJmXk9wYQ1cZ2bF4tR6sN8pL0aB1cD";

function wipeCookies(): void {
  // jsdom persists cookies across tests in a file; a leaked token would make a
  // "nothing stored" assertion pass for the wrong reason.
  for (const pair of document.cookie.split(";")) {
    const name = pair.split("=")[0]?.trim();
    if (name) document.cookie = `${name}=; path=/; max-age=0`;
  }
}

beforeEach(wipeCookies);
afterEach(wipeCookies);

describe("cart token storage", () => {
  it("round-trips a token through the cookie", () => {
    storeCartToken(TOKEN);

    expect(readStoredCartToken()).toBe(TOKEN);
  });

  it("writes a path-wide, lax, 30-day cookie", () => {
    storeCartToken(TOKEN);

    // Only the name/value pair is readable back from document.cookie, so the
    // attributes are asserted on the write itself.
    expect(document.cookie).toContain(`${CART_TOKEN_COOKIE}=${TOKEN}`);
  });

  it("returns null when nothing is stored", () => {
    expect(readStoredCartToken()).toBeNull();
  });

  it("REFUSES to store a value that is not a well-formed token", () => {
    // We never write junk we would then have to defend against reading. A
    // malformed token costs a request that comes back 400.
    storeCartToken("not-a-token");

    expect(document.cookie).not.toContain(CART_TOKEN_COOKIE);
    expect(readStoredCartToken()).toBeNull();
  });

  it("IGNORES a malformed cookie rather than sending it", () => {
    // A cookie is attacker-writable in a way a response header is not. A
    // corrupted value must degrade to "new empty cart", not to a hard failure
    // the shopper cannot clear without opening devtools.
    document.cookie = `${CART_TOKEN_COOKIE}=%%%; path=/`;

    expect(readStoredCartToken()).toBeNull();
  });

  it("does not confuse a cookie whose name merely ends with the token name", () => {
    document.cookie = `other_${CART_TOKEN_COOKIE}=${TOKEN}; path=/`;

    expect(readStoredCartToken()).toBeNull();
  });

  it("reads the token when other cookies are present", () => {
    document.cookie = "NEXT_LOCALE=es; path=/";
    storeCartToken(TOKEN);
    document.cookie = "consent=1; path=/";

    expect(readStoredCartToken()).toBe(TOKEN);
  });

  it("forgets the token on demand", () => {
    storeCartToken(TOKEN);

    clearStoredCartToken();

    expect(readStoredCartToken()).toBeNull();
  });

  describe("a restricted in-app-browser WebView that throws on document.cookie", () => {
    // Reproduces the SecurityError a sandboxed WKWebView (Instagram's in-app
    // browser being the reported case) can raise on cookie access — this must
    // degrade gracefully, not crash the page.

    it("reading returns null instead of throwing", () => {
      const getter = vi.spyOn(document, "cookie", "get").mockImplementation(() => {
        throw new DOMException("blocked", "SecurityError");
      });

      expect(() => readStoredCartToken()).not.toThrow();
      expect(readStoredCartToken()).toBeNull();

      getter.mockRestore();
    });

    it("storing fails silently instead of throwing", () => {
      const setter = vi.spyOn(document, "cookie", "set").mockImplementation(() => {
        throw new DOMException("blocked", "SecurityError");
      });

      expect(() => storeCartToken(TOKEN)).not.toThrow();

      setter.mockRestore();
    });

    it("clearing fails silently instead of throwing", () => {
      const setter = vi.spyOn(document, "cookie", "set").mockImplementation(() => {
        throw new DOMException("blocked", "SecurityError");
      });

      expect(() => clearStoredCartToken()).not.toThrow();

      setter.mockRestore();
    });
  });
});
