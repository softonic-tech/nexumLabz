import { type Minor, toMinor } from "@nexum/contracts";
import { add, subtract } from "@nexum/money";
import Stripe from "stripe";

import type {
  CatalogProductSnapshot,
  JsonObject,
  OrderLineSnapshot,
  OrderSnapshot,
  PaymentSnapshot,
  PaymentsRepository,
  PaymentsWriter,
  RecordDisputeInput,
  RecordPaymentAttemptInput,
  RecordRefundInput,
  StripeOrderReference,
  UpdatePaymentInput,
} from "../repository/payments.repository";
import { PINNED_STRIPE_API_VERSION } from "../stripe/stripe-api-version";
import type { StripeGateway } from "../stripe/stripe.gateway";
import {
  stripeCheckoutSession,
  stripeCoupon,
  stripePrice,
  stripeProduct,
  stripeRefund,
} from "./stripe-objects";

/**
 * In-memory test doubles.
 *
 * These implement the module's PORTS, so they are checked against a real
 * interface — if a signature changes, these stop compiling. That is the whole
 * reason the services depend on ports instead of on `PrismaService` and the
 * `Stripe` class directly: a double for either of those would need
 * `as unknown as T`, which the engineering rules forbid and which would let the
 * fake silently diverge from the thing it stands in for.
 */

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

export function orderSnapshot(overrides: Partial<OrderSnapshot> = {}): OrderSnapshot {
  const base: OrderSnapshot = {
    id: "11111111-1111-4111-8111-111111111111",
    orderNumber: "NX-2026-000123",
    status: "PENDING",
    email: "customer@example.com",
    locale: "es",
    currency: "EUR",
    grandTotal: toMinor(4999),
    discountTotal: toMinor(0),
    shippingTotal: toMinor(0),
    taxTotal: toMinor(867),
    refundedTotal: toMinor(0),
    stripeCheckoutSessionId: null,
  };

  return Object.assign({}, base, overrides);
}

export function orderLine(overrides: Partial<OrderLineSnapshot> = {}): OrderLineSnapshot {
  const base: OrderLineSnapshot = {
    id: "22222222-2222-4222-8222-222222222222",
    productName: "BPC-157",
    variantName: "10 mg",
    sku: "NX-BPC-10",
    imageUrl: null,
    quantity: 1,
    unitPriceGross: toMinor(4999),
    lineTotalGross: toMinor(4999),
  };

  return Object.assign({}, base, overrides);
}

export function paymentSnapshot(
  overrides: Partial<PaymentSnapshot> = {},
): PaymentSnapshot {
  const base: PaymentSnapshot = {
    id: "33333333-3333-4333-8333-333333333333",
    orderId: "11111111-1111-4111-8111-111111111111",
    status: "SUCCEEDED",
    amount: toMinor(4999),
    currency: "EUR",
    stripePaymentIntentId: "pi_test_intent",
    stripeChargeId: "ch_test_charge",
  };

  return Object.assign({}, base, overrides);
}

// ---------------------------------------------------------------------------
// Repository
// ---------------------------------------------------------------------------

interface StateSnapshot {
  readonly orders: Map<string, OrderSnapshot>;
  readonly outboxLength: number;
  readonly eventsLength: number;
  readonly refundsLength: number;
  readonly disputesLength: number;
  readonly committedReservationsLength: number;
  readonly releasedReservationsLength: number;
}

export interface RecordedOrderEvent {
  readonly orderId: string;
  readonly type: string;
  readonly message: string;
  readonly isInternal: boolean;
}

export interface RecordedOutbox {
  readonly topic: string;
  readonly payload: JsonObject;
}

export class FakePaymentsRepository implements PaymentsRepository {
  readonly orders = new Map<string, OrderSnapshot>();
  readonly lines = new Map<string, OrderLineSnapshot[]>();
  readonly payments: PaymentSnapshot[] = [];
  readonly catalog = new Map<string, CatalogProductSnapshot>();

  readonly refunds: RecordRefundInput[] = [];
  readonly disputes: RecordDisputeInput[] = [];
  readonly orderEvents: RecordedOrderEvent[] = [];
  readonly outbox: RecordedOutbox[] = [];
  /** Order ids whose reservations were converted to a sale (commit at PAID). */
  readonly committedReservationOrders: string[] = [];
  /** Order ids whose reservations were released (payment failed / cancelled). */
  readonly releasedReservationOrders: string[] = [];
  readonly processedEvents = new Set<string>();
  readonly linkedStripeProducts = new Map<string, string>();
  readonly linkedStripePrices = new Map<string, string>();

  /** Set to make the next `runInTransaction` body fail after Stripe succeeded. */
  failNextTransaction = false;

  seedOrder(order: OrderSnapshot, lines: readonly OrderLineSnapshot[] = []): void {
    this.orders.set(order.id, order);
    this.lines.set(order.id, [...lines]);
  }

  seedPayment(payment: PaymentSnapshot): void {
    this.payments.push(payment);
  }

  seedCatalogProduct(product: CatalogProductSnapshot): void {
    this.catalog.set(product.id, product);
  }

  // --- Reads ---------------------------------------------------------------

  async findOrderById(orderId: string): Promise<OrderSnapshot | null> {
    return this.orders.get(orderId) ?? null;
  }

  async findOrderByNumber(orderNumber: string): Promise<OrderSnapshot | null> {
    for (const order of this.orders.values()) {
      if (order.orderNumber === orderNumber) {
        return order;
      }
    }
    return null;
  }

  async findOrderByStripeReference(
    reference: StripeOrderReference,
  ): Promise<OrderSnapshot | null> {
    switch (reference.kind) {
      case "orderId":
        return this.findOrderById(reference.id);

      case "checkoutSession": {
        for (const order of this.orders.values()) {
          if (order.stripeCheckoutSessionId === reference.id) {
            return order;
          }
        }
        return null;
      }

      case "paymentIntent": {
        const payment = this.payments.find(
          (entry) => entry.stripePaymentIntentId === reference.id,
        );
        return payment === undefined ? null : this.findOrderById(payment.orderId);
      }

      case "charge": {
        const payment = this.payments.find(
          (entry) => entry.stripeChargeId === reference.id,
        );
        return payment === undefined ? null : this.findOrderById(payment.orderId);
      }
    }
  }

  async findOrderLines(orderId: string): Promise<readonly OrderLineSnapshot[]> {
    return this.lines.get(orderId) ?? [];
  }

  async findPaymentByIntentId(paymentIntentId: string): Promise<PaymentSnapshot | null> {
    return (
      this.payments.find((entry) => entry.stripePaymentIntentId === paymentIntentId) ??
      null
    );
  }

  async findRefundablePaymentForOrder(orderId: string): Promise<PaymentSnapshot | null> {
    return (
      this.payments.find(
        (entry) => entry.orderId === orderId && entry.status === "SUCCEEDED",
      ) ?? null
    );
  }

  // --- Writes --------------------------------------------------------------

  async recordPaymentAttempt(
    input: RecordPaymentAttemptInput,
  ): Promise<PaymentSnapshot> {
    const payment: PaymentSnapshot = {
      id: `pay_${this.payments.length + 1}`,
      orderId: input.orderId,
      status: input.status,
      amount: input.amount,
      currency: input.currency,
      stripePaymentIntentId: input.stripePaymentIntentId,
      stripeChargeId: null,
    };

    this.payments.push(payment);
    return payment;
  }

  async updatePaymentByIntentId(input: UpdatePaymentInput): Promise<void> {
    const index = this.payments.findIndex(
      (entry) => entry.stripePaymentIntentId === input.stripePaymentIntentId,
    );

    const existing = this.payments[index];
    if (existing === undefined) {
      return;
    }

    this.payments[index] = {
      ...existing,
      status: input.status,
      stripeChargeId: input.stripeChargeId,
    };
  }

  async linkCheckoutSession(orderId: string, checkoutSessionId: string): Promise<void> {
    this.mutateOrder(orderId, (order) => ({
      ...order,
      stripeCheckoutSessionId: checkoutSessionId,
    }));
  }

  async setOrderStatus(orderId: string, status: OrderSnapshot["status"]): Promise<void> {
    this.mutateOrder(orderId, (order) => ({ ...order, status }));
  }

  async markOrderPaid(orderId: string): Promise<void> {
    this.mutateOrder(orderId, (order) => ({ ...order, status: "PAID" }));
  }

  async addRefundedTotal(orderId: string, delta: Minor): Promise<void> {
    this.mutateOrder(orderId, (order) => ({
      ...order,
      refundedTotal: add(order.refundedTotal, delta),
    }));
  }

  async commitReservationsForOrder(orderId: string): Promise<void> {
    this.committedReservationOrders.push(orderId);
  }

  async releaseReservationsForOrder(orderId: string): Promise<void> {
    this.releasedReservationOrders.push(orderId);
  }

  async recordRefund(input: RecordRefundInput): Promise<void> {
    this.refunds.push(input);
  }

  async recordDispute(input: RecordDisputeInput): Promise<void> {
    this.disputes.push(input);
  }

  async appendOrderEvent(input: RecordedOrderEvent): Promise<void> {
    this.orderEvents.push(input);
  }

  async enqueue(topic: string, payload: JsonObject): Promise<void> {
    this.outbox.push({ topic, payload });
  }

  async findCatalogProduct(productId: string): Promise<CatalogProductSnapshot | null> {
    return this.catalog.get(productId) ?? null;
  }

  async linkStripeProduct(productId: string, stripeProductId: string): Promise<void> {
    this.linkedStripeProducts.set(productId, stripeProductId);
  }

  async linkStripePrice(variantId: string, stripePriceId: string): Promise<void> {
    this.linkedStripePrices.set(variantId, stripePriceId);
  }

  // --- Transactions --------------------------------------------------------

  /**
   * Emulates the real thing faithfully enough to test rollback: the event id is
   * recorded FIRST, and if the handler throws, both the id and every write it
   * made are rolled back — which is what the single-transaction design gives us
   * in production.
   */
  async runOnceForEvent(
    event: { readonly id: string; readonly type: string },
    apply: (tx: PaymentsWriter) => Promise<void>,
  ): Promise<boolean> {
    if (this.processedEvents.has(event.id)) {
      return false;
    }

    this.processedEvents.add(event.id);
    const snapshot = this.snapshot();

    try {
      await apply(this);
    } catch (error) {
      this.restore(snapshot);
      this.processedEvents.delete(event.id);
      throw error;
    }

    return true;
  }

  async runInTransaction<T>(apply: (tx: PaymentsWriter) => Promise<T>): Promise<T> {
    const snapshot = this.snapshot();

    try {
      const result = await apply(this);
      if (this.failNextTransaction) {
        this.failNextTransaction = false;
        throw new Error("Simulated commit failure");
      }
      return result;
    } catch (error) {
      this.restore(snapshot);
      throw error;
    }
  }

  // --- Internals -----------------------------------------------------------

  private mutateOrder(
    orderId: string,
    change: (order: OrderSnapshot) => OrderSnapshot,
  ): void {
    const order = this.orders.get(orderId);
    if (order === undefined) {
      return;
    }
    this.orders.set(orderId, change(order));
  }

  private snapshot(): StateSnapshot {
    return {
      orders: new Map(this.orders),
      outboxLength: this.outbox.length,
      eventsLength: this.orderEvents.length,
      refundsLength: this.refunds.length,
      disputesLength: this.disputes.length,
      committedReservationsLength: this.committedReservationOrders.length,
      releasedReservationsLength: this.releasedReservationOrders.length,
    };
  }

  private restore(snapshot: StateSnapshot): void {
    this.orders.clear();
    for (const [id, order] of snapshot.orders) {
      this.orders.set(id, order);
    }
    this.outbox.length = snapshot.outboxLength;
    this.orderEvents.length = snapshot.eventsLength;
    this.refunds.length = snapshot.refundsLength;
    this.disputes.length = snapshot.disputesLength;
    this.committedReservationOrders.length = snapshot.committedReservationsLength;
    this.releasedReservationOrders.length = snapshot.releasedReservationsLength;
  }
}

// ---------------------------------------------------------------------------
// Stripe gateway
// ---------------------------------------------------------------------------

export interface RecordedStripeCall<TParams> {
  readonly params: TParams;
  readonly options: Stripe.RequestOptions;
}

/**
 * A Stripe double that records what it was asked to do.
 *
 * `constructWebhookEvent` delegates to a REAL `Stripe` instance, so signature
 * verification is genuinely exercised in every test that goes through it — the
 * one part of the integration that must never be stubbed, because a webhook
 * endpoint that skips it lets anyone on the internet mark orders paid.
 */
export class FakeStripeGateway implements StripeGateway {
  private readonly sdk: Stripe;

  readonly checkoutSessions: RecordedStripeCall<Stripe.Checkout.SessionCreateParams>[] =
    [];
  readonly refundCalls: RecordedStripeCall<Stripe.RefundCreateParams>[] = [];
  readonly couponCalls: RecordedStripeCall<Stripe.CouponCreateParams>[] = [];
  readonly productCreates: RecordedStripeCall<Stripe.ProductCreateParams>[] = [];
  readonly productUpdates: {
    readonly id: string;
    readonly params: Stripe.ProductUpdateParams;
  }[] = [];
  readonly priceCreates: RecordedStripeCall<Stripe.PriceCreateParams>[] = [];
  readonly archivedPriceIds: string[] = [];

  /** Overrides for what the fake returns. */
  sessionOverrides: Partial<Stripe.Checkout.Session> = {};
  priceLookup = new Map<string, Stripe.Price>();
  createRefundError: Error | null = null;

  constructor(webhookSecret: string) {
    this.sdk = new Stripe(`sk_test_${"0".repeat(24)}`, {
      apiVersion: PINNED_STRIPE_API_VERSION,
    });
    this.webhookSecret = webhookSecret;
  }

  private readonly webhookSecret: string;

  constructWebhookEvent(payload: Buffer | string, signature: string): Stripe.Event {
    return this.sdk.webhooks.constructEvent(payload, signature, this.webhookSecret);
  }

  async createCheckoutSession(
    params: Stripe.Checkout.SessionCreateParams,
    options: Stripe.RequestOptions,
  ): Promise<Stripe.Checkout.Session> {
    this.checkoutSessions.push({ params, options });
    return stripeCheckoutSession(this.sessionOverrides);
  }

  async retrieveCheckoutSession(sessionId: string): Promise<Stripe.Checkout.Session> {
    return stripeCheckoutSession({ id: sessionId });
  }

  async retrievePaymentIntent(paymentIntentId: string): Promise<Stripe.PaymentIntent> {
    throw new Error(`retrievePaymentIntent(${paymentIntentId}) not stubbed`);
  }

  async createOneOffCoupon(
    params: Stripe.CouponCreateParams,
    options: Stripe.RequestOptions,
  ): Promise<Stripe.Coupon> {
    this.couponCalls.push({ params, options });
    return stripeCoupon({ amount_off: params.amount_off ?? null });
  }

  async createRefund(
    params: Stripe.RefundCreateParams,
    options: Stripe.RequestOptions,
  ): Promise<Stripe.Refund> {
    if (this.createRefundError !== null) {
      throw this.createRefundError;
    }

    this.refundCalls.push({ params, options });
    return stripeRefund({
      id: `re_test_${this.refundCalls.length}`,
      amount: params.amount ?? 0,
    });
  }

  async createProduct(
    params: Stripe.ProductCreateParams,
    options: Stripe.RequestOptions,
  ): Promise<Stripe.Product> {
    this.productCreates.push({ params, options });
    return stripeProduct({
      id: `prod_test_${this.productCreates.length}`,
      name: params.name,
    });
  }

  async updateProduct(
    productId: string,
    params: Stripe.ProductUpdateParams,
  ): Promise<Stripe.Product> {
    this.productUpdates.push({ id: productId, params });
    return stripeProduct({ id: productId });
  }

  async retrieveProduct(productId: string): Promise<Stripe.Product> {
    return stripeProduct({ id: productId });
  }

  async createPrice(
    params: Stripe.PriceCreateParams,
    options: Stripe.RequestOptions,
  ): Promise<Stripe.Price> {
    this.priceCreates.push({ params, options });
    return stripePrice({
      id: `price_test_${this.priceCreates.length}`,
      unit_amount: params.unit_amount ?? null,
      currency: params.currency,
    });
  }

  async archivePrice(priceId: string): Promise<Stripe.Price> {
    this.archivedPriceIds.push(priceId);
    return stripePrice({ id: priceId, active: false });
  }

  async retrievePrice(priceId: string): Promise<Stripe.Price> {
    return this.priceLookup.get(priceId) ?? stripePrice({ id: priceId });
  }
}

/** Remaining refundable balance, for assertions. */
export function refundable(order: OrderSnapshot): Minor {
  return subtract(order.grandTotal, order.refundedTotal);
}
