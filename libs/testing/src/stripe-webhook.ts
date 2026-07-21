import { createHmac } from "node:crypto";

/**
 * A GENUINE Stripe webhook signature builder.
 *
 * Why this exists rather than a stub that returns a canned event: if tests
 * bypassed signature verification, `stripe.webhooks.constructEvent` would never
 * run in the test suite, and a bug in how the raw body reaches the controller
 * (the single most common Stripe integration defect — the body arrives
 * JSON-parsed and every signature check fails) would pass every test and fail
 * every real webhook.
 *
 * This produces bytes the real SDK actually verifies, so the whole path is
 * exercised: raw body -> header parse -> HMAC compare.
 */

export interface SignedWebhook {
  /** Exact bytes to POST. Must reach the controller UNPARSED. */
  readonly payload: string;
  /** Value for the `stripe-signature` header. */
  readonly signature: string;
}

export interface BuildWebhookOptions {
  readonly type: string;
  readonly data: Readonly<Record<string, unknown>>;
  readonly secret: string;
  readonly id?: string;
  /** Unix seconds. Override to test the SDK's replay-window rejection. */
  readonly timestamp?: number;
}

/**
 * Build a signed event using Stripe's actual scheme:
 * `t=<ts>,v1=<hex hmac-sha256 of "<ts>.<payload>">`.
 */
export function buildSignedStripeEvent(options: BuildWebhookOptions): SignedWebhook {
  const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);

  const event = {
    id: options.id ?? `evt_test_${Math.random().toString(36).slice(2, 12)}`,
    object: "event",
    // MUST match PINNED_STRIPE_API_VERSION in
    // apps/api/src/modules/payments/stripe/stripe-api-version.ts. A fake that
    // mints events stamped with a different API version than the one the
    // gateway refuses to boot without is a fake that tests a protocol the
    // application never speaks. Not imported from there because libs/testing is
    // `type:testing` and may not depend on an app — so it is duplicated
    // deliberately, and this comment is the link.
    api_version: "2025-08-27.basil",
    created: timestamp,
    type: options.type,
    livemode: false,
    pending_webhooks: 0,
    request: { id: null, idempotency_key: null },
    data: { object: options.data },
  };

  // JSON.stringify output IS the signed byte sequence. Re-serialising it
  // anywhere downstream changes key order or whitespace and breaks the
  // signature — which is exactly the failure this fake is designed to catch.
  const payload = JSON.stringify(event);

  const signedPayload = `${timestamp}.${payload}`;
  const hmac = createHmac("sha256", options.secret).update(signedPayload).digest("hex");

  return { payload, signature: `t=${timestamp},v1=${hmac}` };
}

/**
 * A signature that is well-formed but computed with the WRONG secret.
 *
 * Every webhook controller needs a test proving this is rejected with a 400.
 * An endpoint that accepts unsigned or mis-signed payloads lets anyone on the
 * internet mark any order PAID.
 */
export function buildForgedStripeEvent(
  options: Omit<BuildWebhookOptions, "secret">,
): SignedWebhook {
  return buildSignedStripeEvent({ ...options, secret: "whsec_attacker_controlled" });
}

/** The Stripe test-mode webhook secret used across the suite. */
export const TEST_STRIPE_WEBHOOK_SECRET = "whsec_test_secret_for_unit_tests_only";
