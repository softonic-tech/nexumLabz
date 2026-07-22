import { describe, expect, it } from "vitest";
import { createCheckoutSessionSchema } from "@nexum/contracts";

import { TERMS_VERSION } from "@/lib/legal";

/**
 * The terms version the storefront stamps on every order.
 *
 * THIS IS NOT A STYLE TEST. `createCheckoutSessionSchema` REQUIRES
 * `acceptedTermsVersion` and the API stores it on the order, because "the
 * customer agreed to our terms" is only defensible if we can say WHICH terms.
 * A value this schema rejects would fail every checkout — and it would fail at
 * the last step of the funnel, in production, on the first real order after a
 * change to a one-line constant that looks like documentation.
 *
 * So the assertion that matters is that the constant is a value the CONTRACT
 * accepts, checked against the contract itself rather than against a restated
 * `max(32)` that could drift.
 */

describe("TERMS_VERSION", () => {
  it("is accepted by the checkout request schema the API validates with", () => {
    const parsed = createCheckoutSessionSchema.shape.acceptedTermsVersion.safeParse(TERMS_VERSION);
    expect(parsed.success).toBe(true);
  });

  it("is a `YYYY-MM` stamp, so an order records a dated publication", () => {
    // Not a semver and not a free-form label: the record has to answer "which
    // wording was on the site the day they bought", and a month is the unit the
    // /terms page is edited in.
    expect(TERMS_VERSION).toMatch(/^\d{4}-(0[1-9]|1[0-2])$/);
  });

  it("is a constant, not an environment variable", () => {
    // It must change in the SAME COMMIT as apps/storefront/src/app/[locale]/terms.
    // A deployment variable can drift from the page it describes with nobody
    // noticing until a dispute — which is the one moment the value is read.
    expect(process.env.NEXT_PUBLIC_TERMS_VERSION).toBeUndefined();
    expect(typeof TERMS_VERSION).toBe("string");
  });
});
