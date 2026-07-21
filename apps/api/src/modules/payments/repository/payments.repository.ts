import type {
  CurrencyCode,
  Locale,
  Minor,
  OrderStatus,
  PaymentStatus,
  RefundReason,
  RefundStatus,
} from "@nexum/contracts";

/**
 * The persistence port for everything this module reads and writes.
 *
 * WHY A PORT AND NOT `PrismaService` DIRECTLY: the services below contain the
 * rules that decide whether money moves — refund ceilings, order state
 * transitions, webhook idempotency. Those rules must be unit-testable without a
 * database, and a `PrismaClient` test double cannot be built without
 * `as unknown as PrismaClient`, which the engineering rules forbid and which
 * would also silently rot as the schema changes.
 *
 * The shapes here are DOMAIN snapshots, not Prisma row types. That keeps the
 * generated Prisma types from leaking into service signatures, and it means
 * money crosses this boundary already branded as `Minor` — the conversion from
 * a raw Postgres `Int` happens once, in the adapter.
 */

// ---------------------------------------------------------------------------
// JSON — for outbox payloads, without importing Prisma's own Json types.
// ---------------------------------------------------------------------------

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

/** Outbox payloads are always objects, never bare scalars. */
export type JsonObject = { readonly [key: string]: JsonValue };

// ---------------------------------------------------------------------------
// Read models
// ---------------------------------------------------------------------------

export interface OrderSnapshot {
  readonly id: string;
  readonly orderNumber: string;
  readonly status: OrderStatus;
  readonly email: string;
  readonly locale: Locale;
  readonly currency: CurrencyCode;
  readonly grandTotal: Minor;
  readonly discountTotal: Minor;
  readonly shippingTotal: Minor;
  readonly taxTotal: Minor;
  readonly refundedTotal: Minor;
  readonly stripeCheckoutSessionId: string | null;
}

export interface OrderLineSnapshot {
  readonly id: string;
  readonly productName: string;
  readonly variantName: string | null;
  readonly sku: string;
  readonly imageUrl: string | null;
  readonly quantity: number;
  /** VAT-INCLUSIVE unit price. EU consumer prices are displayed gross. */
  readonly unitPriceGross: Minor;
  readonly lineTotalGross: Minor;
}

export interface PaymentSnapshot {
  readonly id: string;
  readonly orderId: string;
  readonly status: PaymentStatus;
  readonly amount: Minor;
  readonly currency: CurrencyCode;
  readonly stripePaymentIntentId: string | null;
  readonly stripeChargeId: string | null;
}

/** Catalog rows, as far as the Stripe mirror is concerned. */
export interface CatalogVariantSnapshot {
  readonly id: string;
  readonly sku: string;
  readonly displayName: string | null;
  readonly currency: CurrencyCode;
  readonly priceGross: Minor;
  readonly isActive: boolean;
  readonly deleted: boolean;
  readonly stripePriceId: string | null;
}

export interface CatalogProductSnapshot {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string | null;
  /** DRAFT and ARCHIVED both mean "must not be purchasable in Stripe". */
  readonly isPurchasable: boolean;
  readonly deleted: boolean;
  readonly stripeProductId: string | null;
  readonly variants: readonly CatalogVariantSnapshot[];
}

/** How an inbound Stripe object is matched back to one of our orders. */
export type StripeOrderReference =
  | { readonly kind: "checkoutSession"; readonly id: string }
  | { readonly kind: "paymentIntent"; readonly id: string }
  | { readonly kind: "charge"; readonly id: string }
  | { readonly kind: "orderId"; readonly id: string };

// ---------------------------------------------------------------------------
// Write models
// ---------------------------------------------------------------------------

export interface RecordPaymentAttemptInput {
  readonly orderId: string;
  readonly amount: Minor;
  readonly currency: CurrencyCode;
  readonly status: PaymentStatus;
  readonly stripePaymentIntentId: string | null;
}

export interface UpdatePaymentInput {
  readonly stripePaymentIntentId: string;
  readonly status: PaymentStatus;
  readonly stripeChargeId: string | null;
  readonly cardBrand: string | null;
  readonly cardLast4: string | null;
  readonly failureCode: string | null;
  readonly failureMessage: string | null;
  readonly capturedAt: Date | null;
}

export interface RecordRefundInput {
  readonly paymentId: string;
  readonly orderId: string;
  readonly amount: Minor;
  readonly currency: CurrencyCode;
  readonly reason: RefundReason;
  readonly status: RefundStatus;
  readonly stripeRefundId: string | null;
  readonly note: string | null;
  readonly actorId: string | null;
}

export interface RecordDisputeInput {
  readonly orderId: string;
  readonly stripeDisputeId: string;
  readonly status: string;
  readonly reason: string;
  readonly amount: Minor;
  readonly currency: CurrencyCode;
  readonly evidenceDueBy: Date | null;
  readonly closedAt: Date | null;
}

/**
 * The write surface available INSIDE a transaction.
 *
 * Reads are included because a webhook handler must re-read the order under the
 * same transaction it mutates it in — reading outside and writing inside is
 * exactly the race that lets two out-of-order Stripe events both decide the
 * order should be PAID.
 */
export interface PaymentsWriter {
  findOrderById(orderId: string): Promise<OrderSnapshot | null>;
  findOrderByNumber(orderNumber: string): Promise<OrderSnapshot | null>;
  findOrderByStripeReference(
    reference: StripeOrderReference,
  ): Promise<OrderSnapshot | null>;
  findOrderLines(orderId: string): Promise<readonly OrderLineSnapshot[]>;
  findPaymentByIntentId(paymentIntentId: string): Promise<PaymentSnapshot | null>;
  findRefundablePaymentForOrder(orderId: string): Promise<PaymentSnapshot | null>;

  recordPaymentAttempt(input: RecordPaymentAttemptInput): Promise<PaymentSnapshot>;
  updatePaymentByIntentId(input: UpdatePaymentInput): Promise<void>;

  linkCheckoutSession(orderId: string, checkoutSessionId: string): Promise<void>;

  /**
   * Move an order between states. The CALLER is responsible for having asserted
   * the transition is legal (see OrderStatePort) — this is the dumb write.
   */
  setOrderStatus(orderId: string, status: OrderStatus): Promise<void>;
  markOrderPaid(orderId: string, paidAt: Date): Promise<void>;
  addRefundedTotal(orderId: string, delta: Minor): Promise<void>;

  /**
   * Convert this order's still-held stock reservations into a SALE, inside the
   * SAME transaction that marks the order PAID.
   *
   * Decrements `onHand` and `reserved` and writes the append-only SALE ledger
   * entry per reservation. Idempotent by construction: a reservation already
   * released — by a webhook retry, or by the TTL cron — is skipped, so Stripe's
   * out-of-order, aggressively-retried deliveries can never double-decrement
   * stock. This is why the sale is committed HERE, through the writer, and not
   * by calling CatalogModule's ProductInventoryService: that service opens its
   * own transaction, so a webhook rollback would leave stock decremented for an
   * event that never committed. Running it on the writer keeps the stock
   * movement atomic with the PAID transition (spec §4, §9).
   */
  commitReservationsForOrder(orderId: string): Promise<void>;

  /**
   * Release this order's still-held reservations without selling — the payment
   * failed or the order was cancelled, so the withheld stock returns to
   * available. Idempotent via the same `releasedAt` guard.
   */
  releaseReservationsForOrder(orderId: string): Promise<void>;

  recordRefund(input: RecordRefundInput): Promise<void>;
  recordDispute(input: RecordDisputeInput): Promise<void>;

  appendOrderEvent(input: {
    readonly orderId: string;
    readonly type: string;
    readonly message: string;
    readonly isInternal: boolean;
  }): Promise<void>;

  /**
   * Transactional outbox. Enqueued in the SAME transaction as the state change
   * it describes, so an email can never be promised for a payment that rolled
   * back, nor lost because Stripe was slow (spec §9).
   */
  enqueue(topic: string, payload: JsonObject): Promise<void>;

  // --- Catalog mirror bookkeeping -----------------------------------------
  findCatalogProduct(productId: string): Promise<CatalogProductSnapshot | null>;
  linkStripeProduct(productId: string, stripeProductId: string): Promise<void>;
  linkStripePrice(variantId: string, stripePriceId: string): Promise<void>;
}

/**
 * The full repository: everything a writer can do, plus transaction control.
 */
export interface PaymentsRepository extends PaymentsWriter {
  /**
   * Run `apply` exactly once for a given Stripe event id.
   *
   * The `stripe_event` INSERT happens INSIDE the same transaction as the state
   * change, so a duplicate delivery hits a primary-key violation and the whole
   * transaction — event row AND state change — rolls back atomically. That is
   * strictly stronger than a check-then-write, which races against Stripe's own
   * aggressive retries (spec §9).
   *
   * @returns `true` if the work ran, `false` if this event was already applied.
   */
  runOnceForEvent(
    event: { readonly id: string; readonly type: string },
    apply: (tx: PaymentsWriter) => Promise<void>,
  ): Promise<boolean>;

  runInTransaction<T>(apply: (tx: PaymentsWriter) => Promise<T>): Promise<T>;
}

export const PAYMENTS_REPOSITORY = Symbol("PAYMENTS_REPOSITORY");
