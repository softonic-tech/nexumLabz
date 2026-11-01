import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { accountOrigin, accountUrl, ordersUrl } from "@/lib/account";

/**
 * The links out of the storefront and into the customer dashboard.
 *
 * WHAT THESE PROTECT. The header and footer render an account link ONLY when
 * these return a string, and the previous implementation defaulted to a
 * hardcoded production hostname. That is the failure worth a test: a
 * misconfigured environment did not break — it sent customers to a DIFFERENT
 * deployment's account page, which looks exactly like a working link and can
 * only be noticed by someone who checks where they landed. `null` is the whole
 * design, so `null` is what is asserted.
 *
 * `NEXT_PUBLIC_ACCOUNT_URL` is read at CALL time, not at module load, which is
 * what makes these three functions testable without module resetting — and is
 * also why each test must clean up after itself.
 */

const ORIGINAL = process.env.NEXT_PUBLIC_ACCOUNT_URL;

beforeEach(() => {
  delete process.env.NEXT_PUBLIC_ACCOUNT_URL;
});

afterEach(() => {
  if (ORIGINAL === undefined) {
    delete process.env.NEXT_PUBLIC_ACCOUNT_URL;
  } else {
    process.env.NEXT_PUBLIC_ACCOUNT_URL = ORIGINAL;
  }
});

describe("accountOrigin", () => {
  it("is null when no dashboard origin is configured", () => {
    expect(accountOrigin()).toBeNull();
  });

  it("is null for a variable that is set but blank", () => {
    // `NEXT_PUBLIC_ACCOUNT_URL=` in an env file is "unset", not an origin of "".
    process.env.NEXT_PUBLIC_ACCOUNT_URL = "   ";
    expect(accountOrigin()).toBeNull();
  });

  it("strips trailing slashes so a path can be appended safely", () => {
    process.env.NEXT_PUBLIC_ACCOUNT_URL = "https://account.example.com///";
    expect(accountOrigin()).toBe("https://account.example.com");
  });

  it("leaves an origin without a trailing slash alone", () => {
    process.env.NEXT_PUBLIC_ACCOUNT_URL = "http://localhost:3101";
    expect(accountOrigin()).toBe("http://localhost:3101");
  });
});

describe("accountUrl", () => {
  it("is null rather than guessing a hostname", () => {
    expect(accountUrl()).toBeNull();
  });

  it("points at the dashboard ROOT, not at its sign-in page", () => {
    // The customer layout redirects an anonymous visitor to /sign-in itself, so
    // linking there directly would send a SIGNED-IN customer through a login
    // screen they do not need.
    process.env.NEXT_PUBLIC_ACCOUNT_URL = "http://localhost:3101";
    expect(accountUrl()).toBe("http://localhost:3101/");
  });

  it("keeps the visitor's language — English is the unprefixed default, like this app", () => {
    process.env.NEXT_PUBLIC_ACCOUNT_URL = "http://localhost:3101";
    expect(accountUrl("en")).toBe("http://localhost:3101/");
    expect(accountUrl("es")).toBe("http://localhost:3101/es/");
    expect(accountUrl("fr")).toBe("http://localhost:3101/fr/");
  });
});

describe("ordersUrl", () => {
  it("is null rather than guessing a hostname", () => {
    expect(ordersUrl()).toBeNull();
  });

  it("mirrors the dashboard's route group, which contributes no URL segment", () => {
    // `(customer)` is a ROUTE GROUP in apps/dashboard, so order history is
    // `/orders` and not `/customer/orders`.
    process.env.NEXT_PUBLIC_ACCOUNT_URL = "https://account.example.com/";
    expect(ordersUrl()).toBe("https://account.example.com/orders");
    expect(ordersUrl("fr")).toBe("https://account.example.com/fr/orders");
  });
});
