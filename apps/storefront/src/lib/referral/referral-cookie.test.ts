import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  REFERRAL_DISCOUNT_COOKIE,
  clearReferralDiscountCookie,
  readReferralDiscountCode,
  referralCookieAttributes,
} from "@/lib/referral/referral-cookie";

const CODE = "AMIGO10";

function wipeCookies(): void {
  // jsdom persists cookies across tests in a file — see `cart-token.test.ts`'s
  // identical note.
  for (const pair of document.cookie.split(";")) {
    const name = pair.split("=")[0]?.trim();
    if (name) document.cookie = `${name}=; path=/; max-age=0`;
  }
}

beforeEach(wipeCookies);
afterEach(wipeCookies);

describe("referralCookieAttributes", () => {
  it("is NOT httpOnly — cart-provider.tsx has to read it client-side", () => {
    expect(referralCookieAttributes().httpOnly).toBe(false);
  });

  it("is host-only — no domain, unlike the shared session cookie", () => {
    expect(referralCookieAttributes().domain).toBeUndefined();
  });

  it("carries a 30-day max age, the promise the affiliate sign-up copy already makes", () => {
    expect(referralCookieAttributes().maxAge).toBe(30 * 24 * 60 * 60);
  });
});

describe("readReferralDiscountCode", () => {
  it("returns null when nothing is stored", () => {
    expect(readReferralDiscountCode()).toBeNull();
  });

  it("reads back a stored code", () => {
    document.cookie = `${REFERRAL_DISCOUNT_COOKIE}=${CODE}; path=/`;
    expect(readReferralDiscountCode()).toBe(CODE);
  });

  it("does not confuse a cookie whose name merely ends with this cookie's name", () => {
    document.cookie = `other_${REFERRAL_DISCOUNT_COOKIE}=${CODE}; path=/`;
    expect(readReferralDiscountCode()).toBeNull();
  });

  it("treats an empty value the same as absent", () => {
    document.cookie = `${REFERRAL_DISCOUNT_COOKIE}=; path=/`;
    expect(readReferralDiscountCode()).toBeNull();
  });

  it("reads the code when other cookies are present", () => {
    document.cookie = "NEXT_LOCALE=es; path=/";
    document.cookie = `${REFERRAL_DISCOUNT_COOKIE}=${CODE}; path=/`;
    document.cookie = "consent=1; path=/";
    expect(readReferralDiscountCode()).toBe(CODE);
  });

  it("returns null instead of throwing when document.cookie is blocked", () => {
    const getter = vi.spyOn(document, "cookie", "get").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });

    expect(() => readReferralDiscountCode()).not.toThrow();
    expect(readReferralDiscountCode()).toBeNull();

    getter.mockRestore();
  });
});

describe("clearReferralDiscountCookie", () => {
  it("removes a stored code", () => {
    document.cookie = `${REFERRAL_DISCOUNT_COOKIE}=${CODE}; path=/`;

    clearReferralDiscountCookie();

    expect(readReferralDiscountCode()).toBeNull();
  });

  it("fails silently instead of throwing when document.cookie is blocked", () => {
    const setter = vi.spyOn(document, "cookie", "set").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });

    expect(() => clearReferralDiscountCookie()).not.toThrow();

    setter.mockRestore();
  });
});
