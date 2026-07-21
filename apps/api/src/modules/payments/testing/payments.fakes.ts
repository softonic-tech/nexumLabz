import { type Minor, toMinor } from "@nexum/contracts";
import { add, subtract } from "@nexum/money";

import type {
  CatalogProductSnapshot,
  JsonObject,
  OrderLineSnapshot,
  OrderSnapshot,
  PaymentSnapshot,
  PaymentsRepository,
  PaymentsWriter,
  ProviderOrderReference,
  RecordDisputeInput,
  RecordPaymentAttemptInput,
  RecordRefundInput,
  UpdatePaymentInput,
  UpsertSettlementPaymentInput,
} from "../repository/payments.repository";

/**
 * In-memory test doubles for the payments persistence port.
 *
 * `FakePaymentsRepository` implements the real `PaymentsRepository`, so it is
 * checked against a real interface — if a signature changes, this stops
 * compiling. That is the whole reason the services depend on a port instead of
 * on `PrismaService` directly: a double for that would need
 * `as unknown as PrismaClient`, which the engineering rules forbid and which
 * would let the fake silently diverge from the thing it stands in for.
 *
 * THIS IS THE ONLY FAKE REPOSITORY IN THE MODULE, and that is deliberate. The
 * checkout/refund lane and the webhook lane were built in parallel and each grew
 * its own — two classes implementing the same port, each modelling a different
 * subset of it. Two fakes for one port is worse than none: a change that breaks
 * an invariant in one can pass every suite that uses the other, and "does the
 * repository behave like this?" acquires two answers. The webhook-specific
 * behaviours (the `provider_event` dedupe ledger with its `derived` flag, the
 * three-way correlation lookup, the never-overwrite `providerOrderId` backfill)
 * are modelled HERE, where every suite gets them.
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
    providerCheckoutToken: null,
    providerOrderId: null,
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
    // Defaults to MIRRORED so existing callers keep working. A test that cares
    // about the sync gate sets it to null explicitly, which reads as the thing
    // it is testing rather than as incidental setup.
    providerVariantId: "tgd_variant_default",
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
    providerPaymentId: "tgd_pay_test",
    providerTransactionId: "tgd_txn_test",
  };

  return Object.assign({}, base, overrides);
}

// ---------------------------------------------------------------------------
// Recorded calls
// ---------------------------------------------------------------------------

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

/** One accepted `provider_event` row, including how its id was derived. */
export interface RecordedProviderEvent {
  readonly id: string;
  readonly type: string;
  readonly derived: boolean;
}

interface StateSnapshot {
  readonly orders: Map<string, OrderSnapshot>;
  readonly payments: PaymentSnapshot[];
  readonly outboxLength: number;
  readonly eventsLength: number;
  readonly refundsLength: number;
  readonly disputesLength: number;
  readonly committedReservationsLength: number;
  readonly releasedReservationsLength: number;
  readonly providerOrderLinksLength: number;
  readonly checkoutTokenLinksLength: number;
}

// ---------------------------------------------------------------------------
// The fake
// ---------------------------------------------------------------------------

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

  /** Every `provider_event` row this fake accepted, in order. */
  readonly providerEvents: RecordedProviderEvent[] = [];
  /** Every `linkProviderOrder` CALL, so a suppressed second write is assertable. */
  readonly providerOrderLinks: { orderId: string; providerOrderId: string }[] = [];
  readonly checkoutTokenLinks: { orderId: string; checkoutToken: string }[] = [];
  /** When each order was marked paid — the settlement time the event carried. */
  readonly paidAt = new Map<string, Date>();
  readonly linkedProviderProducts = new Map<string, string>();
  readonly linkedProviderVariants = new Map<string, string>();

  /** How many times a `runOnceForEvent` body actually executed. */
  handlerRuns = 0;

  /** Set to make the next `runInTransaction` body fail AFTER the gateway succeeded. */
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

  /** The seeded order, or a loud test-setup failure. Never silently undefined. */
  order(orderId = "11111111-1111-4111-8111-111111111111"): OrderSnapshot {
    const found = this.orders.get(orderId);
    if (found === undefined) {
      throw new Error(`Test setup error: no seeded order ${orderId}`);
    }
    return found;
  }

  outboxFor(topic: string): readonly RecordedOutbox[] {
    return this.outbox.filter((entry) => entry.topic === topic);
  }

  emailTemplates(): readonly unknown[] {
    return this.outboxFor("email").map((entry) => entry.payload["templateKey"]);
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

  async findOrderByProviderReference(
    reference: ProviderOrderReference,
  ): Promise<OrderSnapshot | null> {
    switch (reference.kind) {
      case "checkoutToken": {
        for (const order of this.orders.values()) {
          if (order.providerCheckoutToken === reference.id) {
            return order;
          }
        }
        return null;
      }

      // Our own order UUID, round-tripped — a primary-key lookup.
      case "cartToken":
        return this.findOrderById(reference.id);

      case "providerOrderId": {
        for (const order of this.orders.values()) {
          if (order.providerOrderId === reference.id) {
            return order;
          }
        }
        return null;
      }
    }
  }

  async findOrderLines(orderId: string): Promise<readonly OrderLineSnapshot[]> {
    return this.lines.get(orderId) ?? [];
  }

  async findPaymentByProviderId(
    providerPaymentId: string,
  ): Promise<PaymentSnapshot | null> {
    return (
      this.payments.find((entry) => entry.providerPaymentId === providerPaymentId) ?? null
    );
  }

  async findRefundablePaymentForOrder(orderId: string): Promise<PaymentSnapshot | null> {
    return (
      this.payments.find(
        (entry) => entry.orderId === orderId && entry.status === "SUCCEEDED",
      ) ?? null
    );
  }

  async findCatalogProduct(productId: string): Promise<CatalogProductSnapshot | null> {
    return this.catalog.get(productId) ?? null;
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
      providerPaymentId: input.providerPaymentId,
      providerTransactionId: null,
    };

    this.payments.push(payment);
    return payment;
  }

  /**
   * Insert-or-update on `providerPaymentId`, mirroring the production upsert.
   *
   * Modelled as ONE operation, not a find followed by a push, because the whole
   * reason the port has this method is that a check-then-insert is not atomic. A
   * fake that split it in two would let a test pass against an implementation the
   * database rejects.
   */
  async upsertSettlementPayment(input: UpsertSettlementPaymentInput): Promise<void> {
    const index = this.payments.findIndex(
      (entry) => entry.providerPaymentId === input.providerPaymentId,
    );

    const existing = this.payments[index];

    if (existing === undefined) {
      this.payments.push({
        id: `pay_${this.payments.length + 1}`,
        orderId: input.orderId,
        status: input.status,
        amount: input.amount,
        currency: input.currency,
        providerPaymentId: input.providerPaymentId,
        providerTransactionId: null,
      });
      return;
    }

    // `amount` deliberately NOT rewritten — the first settlement figure is the
    // evidence the mismatch path preserves. `orderId` IS re-scoped, mirroring the
    // Prisma repo: `providerPaymentId` is globally unique, so a settlement for one
    // order landing on a row another order created must re-attribute the row to the
    // order this settlement belongs to, not silently mutate the other order's row.
    this.payments[index] = {
      ...existing,
      orderId: input.orderId,
      status: input.status,
    };
  }

  async updatePaymentByProviderId(input: UpdatePaymentInput): Promise<void> {
    // Scoped to the correlated order too: mirrors the production `updateMany` predicate,
    // so an event correlated to order A cannot mutate a paymentId belonging to order B.
    const index = this.payments.findIndex(
      (entry) =>
        entry.providerPaymentId === input.providerPaymentId &&
        entry.orderId === input.orderId,
    );

    const existing = this.payments[index];
    if (existing === undefined) {
      return;
    }

    this.payments[index] = {
      ...existing,
      status: input.status,
      providerTransactionId: input.providerTransactionId,
    };
  }

  async linkCheckoutToken(orderId: string, checkoutToken: string): Promise<void> {
    this.checkoutTokenLinks.push({ orderId, checkoutToken });
    this.mutateOrder(orderId, { providerCheckoutToken: checkoutToken });
  }

  /**
   * Mirrors the production write: a NO-OP when the column is already set.
   *
   * The call is still recorded, so a test can assert the backfill was attempted
   * once and suppressed the second time rather than merely observing that the
   * value did not change — which would also be true if the code never ran.
   */
  async linkProviderOrder(orderId: string, providerOrderId: string): Promise<void> {
    this.providerOrderLinks.push({ orderId, providerOrderId });

    const order = this.orders.get(orderId);

    if (order !== undefined && order.providerOrderId === null) {
      this.mutateOrder(orderId, { providerOrderId });
    }
  }

  async setOrderStatus(orderId: string, status: OrderSnapshot["status"]): Promise<void> {
    this.mutateOrder(orderId, { status });
  }

  async markOrderPaid(orderId: string, paidAt: Date): Promise<void> {
    this.paidAt.set(orderId, paidAt);
    this.mutateOrder(orderId, { status: "PAID" });
  }

  async addRefundedTotal(orderId: string, delta: Minor): Promise<void> {
    const order = this.orders.get(orderId);
    if (order === undefined) {
      return;
    }
    this.mutateOrder(orderId, { refundedTotal: add(order.refundedTotal, delta) });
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

  async linkProviderProduct(productId: string, providerProductId: string): Promise<void> {
    this.linkedProviderProducts.set(productId, providerProductId);
  }

  async linkProviderVariant(variantId: string, providerVariantId: string): Promise<void> {
    this.linkedProviderVariants.set(variantId, providerVariantId);
  }

  // --- Transactions --------------------------------------------------------

  /**
   * Models the real thing faithfully enough to test BOTH properties that matter.
   *
   * Insert-first-then-run, so a duplicate id short-circuits before the handler
   * can touch anything — the ordering a primary-key violation gives. And if the
   * handler throws, the event row AND every write it made roll back together,
   * which is what the single-transaction design buys in production.
   *
   * What it CANNOT prove is that Postgres actually behaves this way under
   * concurrency; that is what `apps/api-e2e/src/tagada-webhook-dedupe.spec.ts`
   * is for.
   */
  async runOnceForEvent(
    event: { readonly id: string; readonly type: string; readonly derived: boolean },
    apply: (tx: PaymentsWriter) => Promise<void>,
  ): Promise<boolean> {
    if (this.providerEvents.some((entry) => entry.id === event.id)) {
      return false;
    }

    this.providerEvents.push({ ...event });
    const snapshot = this.snapshot();
    this.handlerRuns += 1;

    try {
      await apply(this);
    } catch (error) {
      this.restore(snapshot);
      this.providerEvents.pop();
      this.handlerRuns -= 1;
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

  private mutateOrder(orderId: string, patch: Partial<OrderSnapshot>): void {
    const order = this.orders.get(orderId);
    if (order === undefined) {
      return;
    }
    this.orders.set(orderId, Object.assign({}, order, patch));
  }

  private snapshot(): StateSnapshot {
    return {
      orders: new Map(this.orders),
      payments: [...this.payments],
      outboxLength: this.outbox.length,
      eventsLength: this.orderEvents.length,
      refundsLength: this.refunds.length,
      disputesLength: this.disputes.length,
      committedReservationsLength: this.committedReservationOrders.length,
      releasedReservationsLength: this.releasedReservationOrders.length,
      providerOrderLinksLength: this.providerOrderLinks.length,
      checkoutTokenLinksLength: this.checkoutTokenLinks.length,
    };
  }

  private restore(snapshot: StateSnapshot): void {
    this.orders.clear();
    for (const [id, order] of snapshot.orders) {
      this.orders.set(id, order);
    }
    this.payments.length = 0;
    this.payments.push(...snapshot.payments);
    this.outbox.length = snapshot.outboxLength;
    this.orderEvents.length = snapshot.eventsLength;
    this.refunds.length = snapshot.refundsLength;
    this.disputes.length = snapshot.disputesLength;
    this.committedReservationOrders.length = snapshot.committedReservationsLength;
    this.releasedReservationOrders.length = snapshot.releasedReservationsLength;
    this.providerOrderLinks.length = snapshot.providerOrderLinksLength;
    this.checkoutTokenLinks.length = snapshot.checkoutTokenLinksLength;
  }
}

/** Remaining refundable balance, for assertions. */
export function refundable(order: OrderSnapshot): Minor {
  return subtract(order.grandTotal, order.refundedTotal);
}
