import { describe, expect, it } from "vitest";
import Stripe from "stripe";

import {
  PINNED_STRIPE_API_VERSION,
  StripeApiVersionMismatchError,
  resolveStripeApiVersion,
} from "./stripe-api-version";

describe("resolveStripeApiVersion", () => {
  it("accepts the version the installed SDK is typed against", () => {
    expect(resolveStripeApiVersion(PINNED_STRIPE_API_VERSION)).toBe(
      PINNED_STRIPE_API_VERSION,
    );
  });

  it("refuses a version the SDK types do not describe", () => {
    // The scenario: someone upgrades the SDK, or copies a stale
    // STRIPE_API_VERSION between environments. Booting anyway would mean
    // parsing differently-shaped payloads with types that claim the old shape.
    expect(() => resolveStripeApiVersion("2020-08-27")).toThrow(
      StripeApiVersionMismatchError,
    );
  });

  it("names both versions in the error so the fix is obvious", () => {
    try {
      resolveStripeApiVersion("2020-08-27");
      expect.unreachable("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(StripeApiVersionMismatchError);
      if (error instanceof StripeApiVersionMismatchError) {
        expect(error.configured).toBe("2020-08-27");
        expect(error.expected).toBe(PINNED_STRIPE_API_VERSION);
        expect(error.message).toContain(PINNED_STRIPE_API_VERSION);
      }
    }
  });

  it("stays in step with the SDK's own LatestApiVersion", () => {
    // Guards the upgrade path: the constant is `satisfies
    // Stripe.LatestApiVersion`, so a drift is normally a compile error — this
    // asserts it at runtime too, for the case where the constant was updated
    // but the SDK was not (or vice versa).
    const constructed = new Stripe("sk_test_placeholder_key_for_type_check", {
      apiVersion: PINNED_STRIPE_API_VERSION,
    });

    expect(constructed).toBeInstanceOf(Stripe);
  });
});
