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
  readonly providerCheckoutToken: string | null;
  /**
   * TagadaPay's own order id, BACKFILLED from the first correlated webhook that
   * carries one and never overwritten (§3.3). Null until then.
   *
   * It exists because it is the only identifier guaranteed present on a Tagada
   * `Payment`, so later payment-scoped events — refunds, disputes — can carry
   * nothing else. Correlation rank 3.
   */
  readonly providerOrderId: string | null;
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
  /**
   * The TagadaPay variant id this line is mirrored to, or null when the catalog
   * mirror has not reached it.
   *
   * LOAD-BEARING FOR CHECKOUT. `CheckoutInitParams.items` accepts a `variantId`
   * and NOTHING else — no amount, no price (contract §0 E3) — so the mirror is
   * the only channel through which a price reaches the hosted payment page. A
   * null here means we cannot say what to charge, which is why `startCheckout`
   * refuses with `VariantNotMirroredError` rather than sending a partial cart.
   *
   * Sourced by an explicit lookup, not a relation: `OrderItem.variantId` is a
   * bare nullable uuid with no Prisma relation to `ProductVariant` (the order
   * line must survive the product being purged), so the adapter joins by hand.
   */
  readonly providerVariantId: string | null;
}

export interface PaymentSnapshot {
  readonly id: string;
  readonly orderId: string;
  readonly status: PaymentStatus;
  readonly amount: Minor;
  readonly currency: CurrencyCode;
  readonly providerPaymentId: string | null;
  readonly providerTransactionId: string | null;
}

/** Catalog rows, as far as the TagadaPay mirror is concerned. */
export interface CatalogVariantSnapshot {
  readonly id: string;
  readonly sku: string;
  readonly displayName: string | null;
  readonly currency: CurrencyCode;
  readonly priceGross: Minor;
  readonly isActive: boolean;
  readonly deleted: boolean;
  readonly providerVariantId: string | null;
}

export interface CatalogProductSnapshot {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string | null;
  /** DRAFT and ARCHIVED both mean "must not be purchasable at the provider". */
  readonly isPurchasable: boolean;
  readonly deleted: boolean;
  readonly providerProductId: string | null;
  readonly variants: readonly CatalogVariantSnapshot[];
}

/**
 * How an inbound TagadaPay event is matched back to one of our orders (§3.2).
 *
 * Three keys, resolved in this rank order, first hit wins. Nothing in the SDK
 * types proves ANY of them appears in a CRM webhook body (contract §0 E7, E8),
 * so the design sends all three and needs only one to survive:
 *
 *   1. `checkoutToken` — Tagada's, persisted before the customer ever reaches
 *      the payment page, so it cannot lose a race with the webhook.
 *   2. `cartToken` — OUR order UUID, round-tripped. Independent of anything
 *      Tagada mints, so it survives a null-scraped `checkoutToken`.
 *   3. `providerOrderId` — Tagada's order id, matched against the column we
 *      backfill. The only field guaranteed on a `Payment`.
 */
export type ProviderOrderReference =
  | { readonly kind: "checkoutToken"; readonly id: string }
  | { readonly kind: "cartToken"; readonly id: string }
  | { readonly kind: "providerOrderId"; readonly id: string };

// ---------------------------------------------------------------------------
// Write models
// ---------------------------------------------------------------------------

export interface RecordPaymentAttemptInput {
  readonly orderId: string;
  readonly amount: Minor;
  readonly currency: CurrencyCode;
  readonly status: PaymentStatus;
  readonly providerPaymentId: string | null;
}

export interface UpdatePaymentInput {
  readonly providerPaymentId: string;
  /**
   * The order this event correlated to. SCOPES the update: without it the write
   * keys on `providerPaymentId` alone, so an event correlated to order A that
   * carries a `paymentId` belonging to order B would silently mutate B's
   * settlement row. Both id and order must match for the write to land.
   */
  readonly orderId: string;
  readonly status: PaymentStatus;
  readonly providerTransactionId: string | null;
  readonly cardBrand: string | null;
  readonly cardLast4: string | null;
  readonly failureCode: string | null;
  readonly failureMessage: string | null;
  readonly capturedAt: Date | null;
}

/**
 * A settlement row, written by the webhook plane, keyed on the provider payment
 * id.
 *
 * Separate from `RecordPaymentAttemptInput` because the two have different
 * concurrency requirements, not because their fields differ. An ATTEMPT is
 * written once, by us, from `startCheckout`, before a provider payment id
 * exists. A SETTLEMENT is written by whichever of TagadaPay's several
 * settlement events (`payment/succeeded`, `order/paid`, a retry of either)
 * reaches us first — so the write must be insert-OR-update in one statement.
 * `providerPaymentId` is REQUIRED here, unlike on the attempt: it is the key the
 * upsert turns on, and a settlement row without it could never be reconciled
 * against Tagada anyway.
 */
export interface UpsertSettlementPaymentInput {
  readonly orderId: string;
  readonly amount: Minor;
  readonly currency: CurrencyCode;
  readonly status: PaymentStatus;
  readonly providerPaymentId: string;
  readonly cardBrand: string | null;
  readonly cardLast4: string | null;
  readonly capturedAt: Date | null;
}

export interface RecordRefundInput {
  readonly paymentId: string;
  readonly orderId: string;
  readonly amount: Minor;
  readonly currency: CurrencyCode;
  readonly reason: RefundReason;
  readonly status: RefundStatus;
  readonly providerRefundId: string | null;
  readonly note: string | null;
  readonly actorId: string | null;
}

export interface RecordDisputeInput {
  readonly orderId: string;
  readonly providerDisputeId: string;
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
 * exactly the race that lets two out-of-order provider events both decide the
 * order should be PAID.
 */
export interface PaymentsWriter {
  findOrderById(orderId: string): Promise<OrderSnapshot | null>;
  findOrderByNumber(orderNumber: string): Promise<OrderSnapshot | null>;

  /**
   * Correlate an inbound provider event to one of our orders, TAKING A ROW LOCK
   * ON THE MATCH.
   *
   * THE LOCK IS THE CONTRACT, NOT AN IMPLEMENTATION DETAIL. Every webhook
   * handler downstream of this call is a read-then-write: read `order.status`,
   * decide via `isRedundantTransition`, then write. Under Postgres' default READ
   * COMMITTED an unlocked read makes that a TOCTOU window, and TagadaPay walks
   * straight into it — `payment/succeeded` and `order/paid` describe the SAME
   * settlement, carry DIFFERENT event ids (so `provider_event` never collides),
   * and are delivered concurrently. Measured against real Postgres without the
   * lock: both transactions read AWAITING_PAYMENT, both committed, and one order
   * produced two `payment.succeeded` events, two invoice-allocation jobs (two
   * gap-free invoice numbers), two fulfilment jobs and six emails.
   *
   * Locking here rather than in each handler is deliberate: correlation is the
   * ONE place every webhook path passes through, so the lock cannot be forgotten
   * by a handler added later. It serialises concurrent deliveries for the same
   * order and lets the second one re-read the state the first committed, which is
   * what makes `isRedundantTransition` sound rather than merely usually right.
   *
   * MUST therefore be called inside a transaction — outside one the lock is taken
   * and released by the same statement and guarantees nothing. `runOnceForEvent`
   * is the only caller path, and it always transacts.
   */
  findOrderByProviderReference(
    reference: ProviderOrderReference,
  ): Promise<OrderSnapshot | null>;

  findOrderLines(orderId: string): Promise<readonly OrderLineSnapshot[]>;
  findPaymentByProviderId(providerPaymentId: string): Promise<PaymentSnapshot | null>;
  findRefundablePaymentForOrder(orderId: string): Promise<PaymentSnapshot | null>;

  recordPaymentAttempt(input: RecordPaymentAttemptInput): Promise<PaymentSnapshot>;
  updatePaymentByProviderId(input: UpdatePaymentInput): Promise<void>;

  /**
   * Write the settlement row for a provider payment id: INSERT OR UPDATE, in one
   * statement.
   *
   * Replaces a `findPaymentByProviderId` -> `recordPaymentAttempt` check-then-
   * insert that had no lock behind it. Two concurrent settlement events carrying
   * the same `paymentId` both read null, both inserted, and the loser raised
   * P2002 on the `payment.providerPaymentId` unique index — which escaped the
   * webhook transaction as a 500 on an AUTHENTIC, correctly-signed delivery, and
   * a 5xx is exactly the answer that makes TagadaPay retry forever. Observed as
   * `200 {applied}` alongside `500 {Internal server error}` on a concurrent pair.
   *
   * The `amount` is written on INSERT ONLY and never on update: the ledger must
   * keep the figure the FIRST settlement event reported, because on the mismatch
   * path that reported figure is the evidence an operator reconciles against.
   */
  upsertSettlementPayment(input: UpsertSettlementPaymentInput): Promise<void>;

  /**
   * Record the TagadaPay checkout token against the order, before the customer
   * is redirected. Correlation rank 1.
   */
  linkCheckoutToken(orderId: string, checkoutToken: string): Promise<void>;

  /**
   * Backfill TagadaPay's own order id. Correlation rank 3.
   *
   * MUST BE A NO-OP WHEN ALREADY SET (§3.3). The column is `@unique`, so a
   * blind write would either overwrite a good correlation handle or explode on
   * a redelivery carrying a different id — both inside a webhook transaction
   * that also moves money.
   */
  linkProviderOrder(orderId: string, providerOrderId: string): Promise<void>;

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
   * released — by a webhook retry, or by the TTL cron — is skipped, so TagadaPay's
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
   * back, nor lost because the gateway was slow (spec §9).
   */
  enqueue(topic: string, payload: JsonObject): Promise<void>;

  // --- Catalog mirror bookkeeping -----------------------------------------
  findCatalogProduct(productId: string): Promise<CatalogProductSnapshot | null>;
  linkProviderProduct(productId: string, providerProductId: string): Promise<void>;
  linkProviderVariant(variantId: string, providerVariantId: string): Promise<void>;
}

/**
 * The full repository: everything a writer can do, plus transaction control.
 */
export interface PaymentsRepository extends PaymentsWriter {
  /**
   * Run `apply` exactly once for a given provider event id.
   *
   * The `provider_event` INSERT happens INSIDE the same transaction as the state
   * change, so a duplicate delivery hits a primary-key violation and the whole
   * transaction — event row AND state change — rolls back atomically. That is
   * strictly stronger than a check-then-write, which races against the vendor's
   * own aggressive retries (spec §9).
   *
   * The CRM plane binds no timestamp into its webhook signature (contract §4.3),
   * so this table is the ONLY unconditional replay defence in the system. It may
   * not be relaxed to an advisory check.
   *
   * `derived` says whether the id came from the vendor (`false`) or was
   * synthesised by `providerEventKey` (`true`), and it MUST be persisted:
   * `SELECT derived, count(*) FROM provider_event GROUP BY derived` is what
   * answers, from production, whether the weaker fallback is live at all
   * (§7). Dropping it on the floor makes that question unanswerable.
   *
   * @returns `true` if the work ran, `false` if this event was already applied.
   */
  runOnceForEvent(
    event: {
      readonly id: string;
      readonly type: string;
      readonly derived: boolean;
    },
    apply: (tx: PaymentsWriter) => Promise<void>,
  ): Promise<boolean>;

  runInTransaction<T>(apply: (tx: PaymentsWriter) => Promise<T>): Promise<T>;
}

export const PAYMENTS_REPOSITORY = Symbol("PAYMENTS_REPOSITORY");
