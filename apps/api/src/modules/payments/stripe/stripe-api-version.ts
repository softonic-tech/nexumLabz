import type Stripe from "stripe";

/**
 * The Stripe API version this codebase is TYPED against.
 *
 * `Stripe.LatestApiVersion` is a single string literal baked into the installed
 * SDK's type definitions. Every `Stripe.PaymentIntent`, `Stripe.Event` and
 * `Stripe.Checkout.Session` type in this module describes THAT version's
 * payloads and nothing else.
 *
 * The `satisfies` below is the tripwire: if a future `pnpm up stripe` bumps the
 * SDK's pinned version, this line stops compiling. That is deliberate. A silent
 * version bump changes payload shapes underneath types that still claim the old
 * shape — which is the failure mode spec §9 forbids by requiring a pinned
 * `apiVersion` in the first place.
 */
export const PINNED_STRIPE_API_VERSION = "2025-08-27.basil" satisfies Stripe.LatestApiVersion;

export type PinnedStripeApiVersion = typeof PINNED_STRIPE_API_VERSION;

/**
 * Thrown when `STRIPE_API_VERSION` disagrees with the SDK's pinned version.
 *
 * This is an operator error, not a runtime fault: it means the deployment is
 * configured to speak a protocol version whose responses this build's types
 * misdescribe. Refusing to run is strictly safer than parsing a
 * differently-shaped `payment_intent` with the wrong type and writing the
 * result to the payments table.
 */
export class StripeApiVersionMismatchError extends Error {
  constructor(
    readonly configured: string,
    readonly expected: PinnedStripeApiVersion,
  ) {
    super(
      `STRIPE_API_VERSION is "${configured}" but the installed Stripe SDK is typed ` +
        `against "${expected}". Set STRIPE_API_VERSION="${expected}", or upgrade the ` +
        `SDK and update PINNED_STRIPE_API_VERSION together.`,
    );
    this.name = "StripeApiVersionMismatchError";
  }
}

/**
 * Narrow the configured version string to the SDK's literal type.
 *
 * This is how the module gets a correctly-typed `apiVersion` with no cast: the
 * `!==` comparison against a literal-typed constant narrows `string` down to
 * that literal on the surviving path, so the return is type-safe by proof
 * rather than by assertion.
 */
export function resolveStripeApiVersion(configured: string): PinnedStripeApiVersion {
  if (configured !== PINNED_STRIPE_API_VERSION) {
    throw new StripeApiVersionMismatchError(configured, PINNED_STRIPE_API_VERSION);
  }

  return configured;
}
