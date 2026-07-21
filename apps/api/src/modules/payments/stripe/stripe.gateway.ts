import type Stripe from "stripe";

/**
 * The ONLY surface through which this codebase talks to Stripe.
 *
 * Two reasons it is a port rather than a bare `Stripe` instance:
 *
 * 1. TESTABILITY WITHOUT CASTS. `Stripe` is a large concrete class; a test
 *    double for it would have to be forced into place with `as unknown as
 *    Stripe`. Depending on this narrow interface instead means the fake in
 *    `libs/testing`-style tests implements a real, checked contract — if a
 *    method signature drifts, the fake fails to compile rather than lying at
 *    runtime.
 *
 * 2. AUDITABILITY. Every outbound Stripe call the platform can make is listed
 *    here, in one file. Grepping for "what can we do to Stripe" has exactly one
 *    answer.
 *
 * Every parameter and return type is the SDK's own type. This is a wrapper, not
 * a re-modelling: nothing here re-declares a Stripe shape, so nothing here can
 * drift from one.
 */
export interface StripeGateway {
  /**
   * Verify a webhook signature and parse the event.
   *
   * Takes the RAW bytes deliberately. Stripe signs the exact byte sequence it
   * sent; a `Buffer` that has been through `JSON.parse`/`JSON.stringify` has
   * different key order and whitespace and will never verify.
   *
   * Throws `Stripe.errors.StripeSignatureVerificationError` on a bad signature.
   */
  constructWebhookEvent(payload: Buffer | string, signature: string): Stripe.Event;

  // --- Checkout & payments -------------------------------------------------

  createCheckoutSession(
    params: Stripe.Checkout.SessionCreateParams,
    options: Stripe.RequestOptions,
  ): Promise<Stripe.Checkout.Session>;

  retrieveCheckoutSession(sessionId: string): Promise<Stripe.Checkout.Session>;

  retrievePaymentIntent(paymentIntentId: string): Promise<Stripe.PaymentIntent>;

  /**
   * A one-off, single-redemption coupon expressing an order-level discount.
   *
   * Needed because Checkout line items must sum to the amount we intend to
   * charge; an order-level discount cannot be pushed into a per-line
   * `unit_amount` without re-deriving (and possibly mis-rounding) every line.
   */
  createOneOffCoupon(
    params: Stripe.CouponCreateParams,
    options: Stripe.RequestOptions,
  ): Promise<Stripe.Coupon>;

  // --- Refunds -------------------------------------------------------------

  createRefund(
    params: Stripe.RefundCreateParams,
    options: Stripe.RequestOptions,
  ): Promise<Stripe.Refund>;

  // --- Catalog mirror ------------------------------------------------------

  createProduct(
    params: Stripe.ProductCreateParams,
    options: Stripe.RequestOptions,
  ): Promise<Stripe.Product>;

  updateProduct(
    productId: string,
    params: Stripe.ProductUpdateParams,
  ): Promise<Stripe.Product>;

  retrieveProduct(productId: string): Promise<Stripe.Product>;

  /**
   * Stripe Prices are IMMUTABLE (spec §9). There is deliberately no
   * `updatePrice` on this port: a price change CREATES a new Price and archives
   * the old one. Exposing an update method would invite a call that silently
   * fails to change anything.
   */
  createPrice(
    params: Stripe.PriceCreateParams,
    options: Stripe.RequestOptions,
  ): Promise<Stripe.Price>;

  /** The only legal mutation of an existing Price: `active: false`. */
  archivePrice(priceId: string): Promise<Stripe.Price>;

  retrievePrice(priceId: string): Promise<Stripe.Price>;
}

/**
 * DI token. A symbol rather than the interface name because `StripeGateway` is
 * a TypeScript interface — it does not survive to runtime, so Nest has no
 * metadata to resolve it by.
 */
export const STRIPE_GATEWAY = Symbol("STRIPE_GATEWAY");
