import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import type { ServerEnv } from "@nexum/config";
import Stripe from "stripe";

import { SERVER_CONFIG } from "../../config/config.module";
import { resolveStripeApiVersion } from "./stripe-api-version";
import type { StripeGateway } from "./stripe.gateway";

/**
 * The real Stripe adapter — the single place in the platform that constructs a
 * `Stripe` instance.
 *
 * CONSTRUCTION IS LAZY, AND THAT IS LOAD-BEARING. Nest's testing module
 * `compile()` resolves every provider in the graph, so building the client (and
 * validating the pinned API version) in the constructor would make
 * `app.module.test.ts` — which asserts the whole graph resolves with no
 * external dependencies — fail on a config value it has no reason to care
 * about. Validation happens in `onModuleInit`, which `compile()` does not run
 * but a real `listen()` does. Net effect: fail-fast in production, inert in a
 * DI test.
 */
@Injectable()
export class LiveStripeGateway implements StripeGateway, OnModuleInit {
  private client: Stripe | null = null;

  constructor(@Inject(SERVER_CONFIG) private readonly config: ServerEnv) {}

  /**
   * Fail fast at boot rather than on the first customer's checkout. A
   * mismatched API version is a deployment error, and the worst possible time
   * to discover it is mid-payment.
   */
  onModuleInit(): void {
    this.stripe();
  }

  private stripe(): Stripe {
    if (this.client === null) {
      this.client = new Stripe(this.config.STRIPE_SECRET_KEY, {
        // Narrowed from the validated config string to the SDK's literal type.
        // See resolveStripeApiVersion — no cast involved.
        apiVersion: resolveStripeApiVersion(this.config.STRIPE_API_VERSION),
        typescript: true,
        // Stripe's own retries are safe because every money-creating call in
        // this module carries an Idempotency-Key (spec §9).
        maxNetworkRetries: 2,
        timeout: 20_000,
        appInfo: { name: "nexumlabs-api" },
      });
    }

    return this.client;
  }

  constructWebhookEvent(payload: Buffer | string, signature: string): Stripe.Event {
    return this.stripe().webhooks.constructEvent(
      payload,
      signature,
      this.config.STRIPE_WEBHOOK_SECRET,
    );
  }

  async createCheckoutSession(
    params: Stripe.Checkout.SessionCreateParams,
    options: Stripe.RequestOptions,
  ): Promise<Stripe.Checkout.Session> {
    return this.stripe().checkout.sessions.create(params, options);
  }

  async retrieveCheckoutSession(sessionId: string): Promise<Stripe.Checkout.Session> {
    return this.stripe().checkout.sessions.retrieve(sessionId);
  }

  async retrievePaymentIntent(paymentIntentId: string): Promise<Stripe.PaymentIntent> {
    return this.stripe().paymentIntents.retrieve(paymentIntentId);
  }

  async createOneOffCoupon(
    params: Stripe.CouponCreateParams,
    options: Stripe.RequestOptions,
  ): Promise<Stripe.Coupon> {
    return this.stripe().coupons.create(params, options);
  }

  async createRefund(
    params: Stripe.RefundCreateParams,
    options: Stripe.RequestOptions,
  ): Promise<Stripe.Refund> {
    return this.stripe().refunds.create(params, options);
  }

  async createProduct(
    params: Stripe.ProductCreateParams,
    options: Stripe.RequestOptions,
  ): Promise<Stripe.Product> {
    return this.stripe().products.create(params, options);
  }

  async updateProduct(
    productId: string,
    params: Stripe.ProductUpdateParams,
  ): Promise<Stripe.Product> {
    return this.stripe().products.update(productId, params);
  }

  async retrieveProduct(productId: string): Promise<Stripe.Product> {
    return this.stripe().products.retrieve(productId);
  }

  async createPrice(
    params: Stripe.PriceCreateParams,
    options: Stripe.RequestOptions,
  ): Promise<Stripe.Price> {
    return this.stripe().prices.create(params, options);
  }

  async archivePrice(priceId: string): Promise<Stripe.Price> {
    // The ONLY mutation Stripe permits on an existing Price.
    return this.stripe().prices.update(priceId, { active: false });
  }

  async retrievePrice(priceId: string): Promise<Stripe.Price> {
    return this.stripe().prices.retrieve(priceId);
  }
}
