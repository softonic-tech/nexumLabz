import { Inject, Injectable } from "@nestjs/common";
import {
  currencyCodeSchema,
  toMinor,
  type CurrencyCode,
  type Minor,
} from "@nexum/contracts";
import { subtract } from "@nexum/money";
import type { Logger } from "@nexum/observability";

import { LOGGER } from "../../observability/logger.module";
import {
  ORDER_STATE_PORT,
  isRedundantTransition,
  type OrderStatePort,
} from "../order-state.port";
import {
  PAYMENTS_REPOSITORY,
  type OrderSnapshot,
  type PaymentsRepository,
  type PaymentsWriter,
  type ProviderOrderReference,
} from "../repository/payments.repository";
import { providerEventKey } from "./provider-event-id";
import {
  correlationSchema,
  isHandledEventType,
  settlementSchema,
  type TagadaWebhookEnvelope,
} from "./tagada-webhook.schemas";

/**
 * What happened to one inbound event. Returned rather than logged-and-forgotten
 * so the controller can report it and the tests can assert on it.
 */
export type WebhookOutcome =
  | { readonly status: "applied"; readonly type: string }
  | { readonly status: "duplicate"; readonly type: string }
  | { readonly status: "ignored"; readonly type: string; readonly reason: string }
  | { readonly status: "unmatched"; readonly type: string }
  | { readonly status: "unparsable" }
  | { readonly status: "conflicted" }
  | { readonly status: "stale"; readonly type: string };

/** Why a reported settlement was refused. Recorded on the order event and the alert. */
export type MismatchReason = "AMOUNT_ABSENT" | "AMOUNT_DIFFERS" | "CURRENCY_DIFFERS";

/**
 * The §6.1 settlement decision, as a value.
 *
 * `SETTLE ⟺ amount !== undefined ∧ currency !== undefined
 *         ∧ currency.toUpperCase() === order.currency
 *         ∧ toMinor(amount) === order.grandTotal`
 */
export type SettlementVerdict =
  | { readonly settle: true; readonly amount: Minor; readonly currency: CurrencyCode }
  | { readonly settle: false; readonly reason: MismatchReason };

/** A unit of work to run inside the dedupe transaction, against a correlated order. */
type EventHandler = (tx: PaymentsWriter, order: OrderSnapshot) => Promise<void>;

/**
 * Internal sentinel: the event verified, parsed and carried a correlation key, but that
 * key matched no order of ours AT THE MOMENT this delivery ran.
 *
 * It is thrown from INSIDE the `runOnceForEvent` transaction on purpose, so the transaction
 * — and with it the `provider_event` dedupe INSERT — rolls back. A no-op that COMMITTED its
 * dedupe row would burn the event's identity: TagadaPay's legitimate redelivery of that same
 * event (which is exactly what happens when `order/paid` arrives before `providerOrderId`
 * has been backfilled, or before the order is visible) would then be swallowed as a
 * duplicate and never applied, stranding the order in AWAITING_PAYMENT forever. Rolling back
 * keeps the key unused so the redelivery re-runs and correlates. `handleEvent` catches it and
 * maps it to an `unmatched` 200 — never a 4xx, which would put the un-originated event into a
 * retry loop.
 */
class UnmatchedEventError extends Error {
  constructor() {
    super("TagadaPay event carried a correlation key that matched no order");
    this.name = "UnmatchedEventError";
  }
}

/**
 * `provider_event.type` for a verified body we could not parse.
 *
 * Not a TagadaPay event type — it is ours, and it is deliberately distinguishable so the
 * §7 `derived` audit can exclude these rows. Fits `VarChar(64)`.
 */
export const UNPARSABLE_EVENT_TYPE = "webhook/unparsable";

/**
 * Prefix for the synthetic dedupe key of an unparsable body.
 *
 * 11 chars + a 64-char SHA-256 hex digest = 75, comfortably inside the
 * `provider_event.id VarChar(128)` column. It cannot collide with a vendor id (those do
 * not carry this prefix) nor with `provider-event-id.ts`'s `derived:` keys.
 */
export const UNPARSABLE_EVENT_ID_PREFIX = "unparsable:";

/**
 * `provider_event.type` for a verified body that disagreed with ITSELF on a
 * settlement-critical key across its envelope layers (§5). Distinguishable from a real
 * event type and from `webhook/unparsable`, and `derived: true` so the §7 audit excludes
 * it. Fits `VarChar(64)`.
 */
export const CONFLICTED_EVENT_TYPE = "webhook/conflicted";

/**
 * Prefix for the synthetic dedupe key of a self-contradictory body. Keyed on the SHA-256
 * of the exact signed bytes, so a replay of the same conflicting body collides and pages
 * once. Cannot collide with a vendor id or with the `unparsable:` / `derived:` keys.
 */
export const CONFLICTED_EVENT_ID_PREFIX = "conflicted:";

/**
 * Decide whether an inbound event may settle an order.
 *
 * ABSENCE IS NEVER AGREEMENT. An event that does not say what was charged cannot prove
 * the right amount was charged, so it may not settle an order — it lands in
 * PAYMENT_MISMATCH with reason `AMOUNT_ABSENT`. This is the direct consequence of the
 * approved spec's "treat the webhook's reported amount as untrusted input".
 *
 * `order.grandTotal` is OUR recomputed total and stays authoritative; nothing here can
 * change it. The schema's `.int()` already guarantees `toMinor` cannot throw, which is
 * intentional belt-and-braces.
 *
 * Exported and pure so the amount check is testable without a database, a transaction or
 * a Nest container. It is the single most important predicate in the payments module.
 */
export function verifySettlement(
  event: TagadaWebhookEnvelope,
  order: OrderSnapshot,
): SettlementVerdict {
  // Parsed through `settlementSchema` rather than by two hand-written
  // `!== undefined` tests, so the exported schema IS the control instead of a
  // second, decorative copy of it.
  const reported = settlementSchema.safeParse({
    amount: event.amount,
    currency: event.currency,
  });

  if (!reported.success) {
    return { settle: false, reason: "AMOUNT_ABSENT" };
  }

  const reportedCurrency = currencyCodeSchema.safeParse(reported.data.currency.toUpperCase());

  if (!reportedCurrency.success || reportedCurrency.data !== order.currency) {
    return { settle: false, reason: "CURRENCY_DIFFERS" };
  }

  const reportedAmount = toMinor(reported.data.amount);

  if (reportedAmount !== order.grandTotal) {
    return { settle: false, reason: "AMOUNT_DIFFERS" };
  }

  return { settle: true, amount: reportedAmount, currency: reportedCurrency.data };
}

@Injectable()
export class TagadaWebhookService {
  constructor(
    @Inject(PAYMENTS_REPOSITORY) private readonly repository: PaymentsRepository,
    @Inject(ORDER_STATE_PORT) private readonly orderState: OrderStatePort,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /**
   * Apply one VERIFIED, PARSED, FRESH TagadaPay event, exactly once.
   *
   * The controller owns steps 1-7 of the §4.1 sequence (raw body, signature,
   * JSON.parse, zod, freshness). By the time an envelope reaches this method its
   * authenticity is already established, so everything here is business logic.
   *
   * IDEMPOTENCY IS STRUCTURAL, not a check — but READ WHAT IT ACTUALLY COVERS.
   * `runOnceForEvent` inserts the `provider_event` row and runs the handler in ONE
   * transaction, so a REDELIVERY OF THE SAME EVENT ID hits a primary-key violation and
   * the entire transaction — event row AND state change — rolls back atomically. A
   * check-then-write would race against the vendor's own retries. The CRM plane binds no
   * timestamp into its signature (§4.3), so this table is the only UNCONDITIONAL replay
   * defence in the system; it may not be relaxed to an advisory check.
   *
   * WHAT THE DEDUPE TABLE DOES NOT COVER, and this was a real defect rather than a
   * theoretical one: `payment/succeeded` and `order/paid` describe the SAME settlement
   * and carry DIFFERENT event ids, so `provider_event` never collides and both
   * transactions are free to run. The guard that stops them both settling the order is
   * `isRedundantTransition` below — and that guard is only sound because
   * `findOrderByProviderReference` takes a `FOR UPDATE` row lock on the order, which
   * serialises the two transactions and makes the status this handler reads the status
   * the other transaction actually committed. Without the lock, both read
   * AWAITING_PAYMENT under READ COMMITTED, both pass the guard, and one order produces
   * two invoice numbers and two fulfilment jobs. Do not remove that lock; the
   * concurrency test in `apps/api-e2e/src/tagada-webhook-dedupe.spec.ts` is what proves
   * it is still there.
   *
   * The handler does the minimum needed to record state and then ENQUEUES the real work
   * (emails, invoices, fulfilment), which is what keeps the ACK fast enough that Tagada
   * does not start retrying.
   */
  async handleEvent(event: TagadaWebhookEnvelope): Promise<WebhookOutcome> {
    const handler = this.resolveHandler(event);

    if (handler === null) {
      // Not an error. Tagada sends whatever the store is subscribed to, and a 200 on an
      // unhandled type stops it retrying forever.
      return {
        status: "ignored",
        type: event.type,
        reason: "No handler registered for this event type",
      };
    }

    // Cheap pre-flight: an event carrying none of the three correlation keys can never
    // match an order, so there is nothing to dedupe and nothing to transact. The
    // in-transaction `resolveOrder` still handles the case where keys ARE present but
    // match nothing of ours.
    const correlation = correlationSchema.safeParse({
      ...(event.checkoutToken !== undefined ? { checkoutToken: event.checkoutToken } : {}),
      ...(event.cartToken !== undefined ? { cartToken: event.cartToken } : {}),
      ...(event.orderId !== undefined ? { orderId: event.orderId } : {}),
    });

    if (!correlation.success) {
      this.logger.warn(
        { eventType: event.type },
        "TagadaPay event carries no correlation key (checkoutToken, cartToken, orderId)",
      );
      return { status: "unmatched", type: event.type };
    }

    const key = providerEventKey(event);

    // An event that correlated to no order must NOT commit its dedupe row (see
    // `UnmatchedEventError`), so the "did not correlate" answer is carried out of the
    // transaction by THROWING that sentinel rather than by a mutable flag that returns
    // normally — a normal return commits the row and permanently poisons the event's
    // dedupe key against its own legitimate redelivery.
    let applied: boolean;
    try {
      applied = await this.repository.runOnceForEvent(
        { id: key.id, type: event.type, derived: key.derived },
        async (tx) => {
          const order = await this.resolveOrder(tx, event);

          if (order === null) {
            throw new UnmatchedEventError();
          }

          // Backfill BEFORE the handler runs, in the same transaction, so a later
          // payment-scoped event (a refund, a dispute) that carries only Tagada's own
          // order id can still find us. Never overwrites (§3.3).
          if (event.orderId !== undefined && order.providerOrderId === null) {
            await tx.linkProviderOrder(order.id, event.orderId);
          }

          await handler(tx, order);
        },
      );
    } catch (error) {
      if (error instanceof UnmatchedEventError) {
        // The dedupe row rolled back with the transaction, so a redelivery will re-run.
        return { status: "unmatched", type: event.type };
      }
      throw error;
    }

    if (!applied) {
      this.logger.info(
        { eventId: key.id, eventType: event.type, derived: key.derived },
        "Duplicate TagadaPay event ignored",
      );
      return { status: "duplicate", type: event.type };
    }

    return { status: "applied", type: event.type };
  }

  /**
   * A body whose SIGNATURE VERIFIED but whose shape we could not parse.
   *
   * This is the loudest thing that can happen without money moving: the bytes are
   * provably from TagadaPay, and we do not understand them. It must never become a 400 —
   * a 4xx makes the vendor retry a payload we will keep failing on, producing a retry
   * storm on top of an outage. The correct outcome is ONE alert, one error log, and an
   * order visibly stuck in AWAITING_PAYMENT for an operator to find.
   *
   * "ONE alert" IS THE LOAD-BEARING WORD, and getting it wrong was a real defect. This
   * path used to open its own transaction and enqueue unconditionally, outside
   * `runOnceForEvent` entirely — so a single captured delivery, replayed, wrote a fresh
   * outbox row and paged an operator again on every POST, forever, with no dedupe and no
   * freshness check in front of it (the freshness window needs a PARSED timestamp, which
   * by definition this body does not have). An unbounded, un-deduped write reachable by
   * replay is exactly what §4.1 step 8 exists to forbid.
   *
   * The fix is to give the unparsable body an identity of its own: the SHA-256 of the
   * exact signed bytes. Identical bytes produce an identical key, so a replay collides on
   * the `provider_event` primary key and does nothing at all — the same mechanism, and
   * the same transaction boundary, that protects a parsable event. Distinct bytes still
   * alert, which is the behaviour that matters; producing them requires the signing
   * secret, since the digest is only ever computed on a body that already passed the
   * HMAC.
   *
   * The row is typed `webhook/unparsable` so the §7 audit query
   * (`SELECT derived, count(*) FROM provider_event GROUP BY derived`) can exclude it —
   * these rows are `derived: true` by construction and would otherwise be read as
   * evidence that the weak synthesised-id fallback is live on real events.
   *
   * The alert rides the transactional outbox like everything else, so it survives a
   * process restart.
   *
   * @param bodyDigest SHA-256 hex of the raw, verified request body.
   */
  async recordUnparsable(bodyDigest: string, issues: readonly string[]): Promise<void> {
    const applied = await this.repository.runOnceForEvent(
      {
        id: `${UNPARSABLE_EVENT_ID_PREFIX}${bodyDigest}`,
        type: UNPARSABLE_EVENT_TYPE,
        derived: true,
      },
      async (tx) => {
        await tx.enqueue("notifications", {
          kind: "webhook-unparsable",
          provider: "TAGADA",
          bodyDigest,
          issues: [...issues],
          detectedAt: new Date().toISOString(),
        });
      },
    );

    if (!applied) {
      // Deliberately `info`, not `error`. The first delivery already paged; a replay of
      // the same bytes is noise, and paging on it is how an alert channel gets muted.
      this.logger.info(
        { bodyDigest },
        "Replay of an already-reported unparsable TagadaPay webhook body; no new alert",
      );
      return;
    }

    this.logger.error(
      { issues, bodyDigest },
      "TagadaPay webhook signature verified but body failed schema validation",
    );
  }

  /**
   * A verified body that CONTRADICTS ITSELF on a settlement-critical key (§5).
   *
   * `flattenTagadaEnvelope` merges the envelope layers with the innermost winning, which
   * is the right default for a nested event object. But when two layers carry DIFFERENT
   * values for `amount`, `currency`, a correlation key or `paymentId`, letting the deepest
   * copy win silently would settle the order against a figure decided by layer depth
   * rather than by the schema — and the §6 amount check would be comparing our total
   * against whichever copy sat deepest, with nothing refusing the ambiguity. The module's
   * rule everywhere else is that an unresolved discrepancy about money goes to an operator,
   * never to a silent settlement; this is that rule applied one step earlier, at the
   * envelope. The event is NOT acted on: no settlement, no state change.
   *
   * Identical mechanics to `recordUnparsable`: the alert is deduped on the SHA-256 of the
   * signed bytes, so a replay of the same contradictory body pages once, and the row is
   * typed `webhook/conflicted` / `derived: true` so the §7 audit excludes it. Returning a
   * 200 (the controller's job) keeps TagadaPay from retry-storming a payload we will keep
   * refusing.
   *
   * @param bodyDigest SHA-256 hex of the raw, verified request body.
   * @param conflicts the settlement-critical keys that disagreed across layers.
   */
  async recordConflicted(bodyDigest: string, conflicts: readonly string[]): Promise<void> {
    const applied = await this.repository.runOnceForEvent(
      {
        id: `${CONFLICTED_EVENT_ID_PREFIX}${bodyDigest}`,
        type: CONFLICTED_EVENT_TYPE,
        derived: true,
      },
      async (tx) => {
        await tx.enqueue("notifications", {
          kind: "webhook-conflicted",
          provider: "TAGADA",
          bodyDigest,
          conflicts: [...conflicts],
          detectedAt: new Date().toISOString(),
        });
      },
    );

    if (!applied) {
      this.logger.info(
        { bodyDigest },
        "Replay of an already-reported self-contradictory TagadaPay webhook body; no new alert",
      );
      return;
    }

    this.logger.error(
      { conflicts, bodyDigest },
      "TagadaPay webhook disagreed with itself on a settlement-critical key across envelope " +
        "layers; refused to act",
    );
  }

  /**
   * Map a slash-format CRM event type to its handler.
   *
   * The Stripe integration switched on a DISCRIMINATED UNION, which narrowed the payload
   * for free. The SDK ships no CRM event type at all (§0 E7), so the discriminant here is
   * a validated string and the payload is the flat, zod-parsed envelope. Everything the
   * handlers read was declared and parsed by `tagadaWebhookEnvelopeSchema`.
   */
  private resolveHandler(event: TagadaWebhookEnvelope): EventHandler | null {
    if (!isHandledEventType(event.type)) {
      return null;
    }

    switch (event.type) {
      case "payment/succeeded":
      case "order/paid":
        return async (tx, order) => {
          await this.applySettlement(tx, order, event);
        };

      case "payment/failed":
      case "payment/rejected":
      case "order/failed":
        return async (tx, order) => {
          await this.applyFailed(tx, order, event);
        };

      case "payment/refunded":
      case "order/refunded":
        return async (tx, order) => {
          await this.reconcileRefund(tx, order, event);
        };
    }
  }

  // -------------------------------------------------------------------------
  // Settlement
  // -------------------------------------------------------------------------

  private async applySettlement(
    tx: PaymentsWriter,
    order: OrderSnapshot,
    event: TagadaWebhookEnvelope,
  ): Promise<void> {
    if (this.isOperatorHeld(order, event)) {
      return;
    }

    const verdict = verifySettlement(event, order);

    if (!verdict.settle) {
      await this.applyMismatch(tx, order, event, verdict.reason);
      return;
    }

    await this.applyPaid(tx, order, event, verdict.amount, verdict.currency);
  }

  private async applyPaid(
    tx: PaymentsWriter,
    order: OrderSnapshot,
    event: TagadaWebhookEnvelope,
    amount: Minor,
    currency: CurrencyCode,
  ): Promise<void> {
    // `payment/succeeded` and `order/paid` both describe the same settlement and carry
    // DIFFERENT event ids, so the dedupe table does not collapse them — the second must
    // be recognised as redundant here rather than throwing PAID -> PAID. This is also
    // what stops a late success event walking an order out of PAYMENT_MISMATCH: that
    // pair is redundant by construction in `isRedundantTransition`.
    if (isRedundantTransition(order.status, "PAID")) {
      this.logger.info(
        { orderNumber: order.orderNumber, status: order.status },
        "Paid event ignored; order already settled or awaiting operator resolution",
      );
      return;
    }

    this.orderState.assertTransition(order.status, "PAID");

    await this.recordSettlementPayment(tx, order, event, "SUCCEEDED", amount, currency);

    await tx.markOrderPaid(order.id, this.eventTime(event));

    // The sale is confirmed, so the reserved stock leaves for good — decremented in THIS
    // transaction so the stock movement is atomic with PAID and can never be lost to a
    // rollback. Idempotent, so an out-of-order re-delivery cannot double-decrement.
    await tx.commitReservationsForOrder(order.id);

    await tx.appendOrderEvent({
      orderId: order.id,
      type: "payment.succeeded",
      message: `Payment confirmed for ${amount} ${currency}`,
      isInternal: false,
    });

    // Everything expensive is queued. The webhook ACKs in milliseconds; the worker does
    // the work with retry and a DLQ behind it.
    for (const templateKey of ["order-confirmation", "payment-receipt"] as const) {
      await tx.enqueue("email", {
        templateKey,
        orderId: order.id,
        orderNumber: order.orderNumber,
        locale: order.locale,
        recipient: order.email,
      });
    }

    await tx.enqueue("email", {
      templateKey: "admin-new-order",
      orderId: order.id,
      orderNumber: order.orderNumber,
      locale: "es",
    });

    // Gap-free invoice numbers are allocated at PAID ONLY. The sequence belongs to the
    // invoices module; this is the trigger.
    await tx.enqueue("invoice-pdf", {
      action: "allocate-and-render",
      orderId: order.id,
      orderNumber: order.orderNumber,
    });

    await tx.enqueue("order-fulfilment", {
      action: "prepare",
      orderId: order.id,
      orderNumber: order.orderNumber,
    });
  }

  /**
   * TagadaPay says money moved, but not the money we asked for.
   *
   * All of it or none of it, inside the dedupe transaction.
   *
   * WHAT THIS DELIBERATELY DOES NOT DO, and the non-obvious half first:
   *
   *   - It does NOT release the stock reservations. Money may very well have moved — the
   *     event says a payment SUCCEEDED — so handing the stock back would let the same
   *     units be sold twice while a paid-for order is still open. STOCK STAYS RESERVED
   *     AND HELD until an operator resolves the order. That is the opposite of what
   *     `applyFailed` does, and it is intentional.
   *   - It does NOT commit the reservations either. Nothing has been sold at a price we
   *     agreed to.
   *   - It does NOT mark the order paid.
   *   - It enqueues nothing customer-facing and nothing gap-free-numbered: no
   *     confirmation, no receipt, no invoice, no fulfilment. An unreconciled payment must
   *     not produce an invoice number.
   *
   * What it DOES do is make the discrepancy impossible to miss: the order stops in a
   * dedicated state, the ledger records BOTH figures, the customer-visible timeline says
   * what happened, and an operator is paged.
   */
  private async applyMismatch(
    tx: PaymentsWriter,
    order: OrderSnapshot,
    event: TagadaWebhookEnvelope,
    reason: MismatchReason,
  ): Promise<void> {
    if (isRedundantTransition(order.status, "PAYMENT_MISMATCH")) {
      this.logger.warn(
        { orderNumber: order.orderNumber, status: order.status, reason },
        "Payment mismatch event ignored; order already in that state or settled",
      );
      return;
    }

    this.orderState.assertTransition(order.status, "PAYMENT_MISMATCH");

    const reportedAmount = event.amount ?? null;
    const reportedCurrency = event.currency?.toUpperCase() ?? null;

    // The ledger must show what Tagada says AND what we say. Recorded with the REPORTED
    // amount, not ours — an operator reconciling this needs the provider's figure.
    if (reportedAmount !== null && reportedCurrency !== null) {
      const parsedCurrency = currencyCodeSchema.safeParse(reportedCurrency);

      if (parsedCurrency.success) {
        await this.recordSettlementPayment(
          tx,
          order,
          event,
          "SUCCEEDED",
          toMinor(reportedAmount),
          parsedCurrency.data,
        );
      }
      // A currency we do not recognise at all cannot be written to a typed column. The
      // order event and the alert below carry the raw strings verbatim, which is what an
      // operator actually reads.
    }

    await tx.setOrderStatus(order.id, "PAYMENT_MISMATCH");

    await tx.appendOrderEvent({
      orderId: order.id,
      type: "payment.mismatch",
      message:
        `Tagada reported ${reportedAmount ?? "no amount"} ${reportedCurrency ?? ""}`.trim() +
        `; order total is ${order.grandTotal} ${order.currency} (${reason})`,
      isInternal: false,
    });

    await tx.enqueue("notifications", {
      kind: "payment-mismatch",
      orderId: order.id,
      orderNumber: order.orderNumber,
      reportedAmount,
      reportedCurrency,
      expectedAmount: order.grandTotal,
      expectedCurrency: order.currency,
      reason,
      providerPaymentId: event.paymentId ?? null,
    });

    this.logger.error(
      {
        orderNumber: order.orderNumber,
        reason,
        reportedAmount,
        reportedCurrency,
        expectedAmount: order.grandTotal,
        expectedCurrency: order.currency,
      },
      "Payment amount mismatch; order parked in PAYMENT_MISMATCH",
    );
  }

  // -------------------------------------------------------------------------
  // Failure
  // -------------------------------------------------------------------------

  private async applyFailed(
    tx: PaymentsWriter,
    order: OrderSnapshot,
    event: TagadaWebhookEnvelope,
  ): Promise<void> {
    // FIRST, before the redundancy guard and before any write: an order on operator hold
    // is off limits to this handler entirely. `isRedundantTransition` does NOT cover the
    // PAYMENT_MISMATCH -> FAILED edge, and the release below is the one that hurts.
    if (this.isOperatorHeld(order, event)) {
      return;
    }

    // The redundancy guard runs BEFORE any ledger write. A late, out-of-order
    // `payment/failed` for an order that is already PAID (or beyond) carries a DISTINCT
    // event id, so the dedupe table does not collapse it; if the ledger were mutated
    // first, it would stamp the settled payment row FAILED with `capturedAt: null` —
    // wiping the settlement record — and only THEN return early, leaving the order PAID
    // while its payment row says FAILED. Deciding redundancy first keeps the ledger and
    // the order status in agreement: a stale failure touches neither.
    if (isRedundantTransition(order.status, "FAILED")) {
      this.logger.info(
        { orderNumber: order.orderNumber, status: order.status },
        "Failure event ignored; order already settled",
      );
      return;
    }

    if (event.paymentId !== undefined) {
      await tx.updatePaymentByProviderId({
        providerPaymentId: event.paymentId,
        orderId: order.id,
        status: "FAILED",
        providerTransactionId: null,
        cardBrand: null,
        cardLast4: null,
        failureCode: event.failureCode ?? null,
        failureMessage: event.failureMessage ?? null,
        capturedAt: null,
      });
    }

    this.orderState.assertTransition(order.status, "FAILED");
    await tx.setOrderStatus(order.id, "FAILED");

    // The payment failed, so the stock this order was holding returns to the shelf in the
    // same transaction — otherwise an abandoned failed checkout withholds inventory until
    // the TTL cron eventually reaps it. Contrast `applyMismatch`, where money may have
    // moved and the stock must stay held.
    await tx.releaseReservationsForOrder(order.id);

    const message = event.failureMessage ?? "Payment failed";

    await tx.appendOrderEvent({
      orderId: order.id,
      type: "payment.failed",
      message: event.failureCode === undefined ? message : `${event.failureCode}: ${message}`,
      isInternal: false,
    });

    await tx.enqueue("email", {
      templateKey: "payment-failed",
      orderId: order.id,
      orderNumber: order.orderNumber,
      locale: order.locale,
      recipient: order.email,
    });
  }

  // -------------------------------------------------------------------------
  // Refunds
  // -------------------------------------------------------------------------

  /**
   * Converge our refunded total with Tagada's.
   *
   * `payment/refunded` fires for refunds WE issued (already recorded by PaymentsService)
   * and for refunds an operator issued directly in the Tagada dashboard. Rather than
   * trying to tell them apart, this compares the totals and records only the DIFFERENCE —
   * which makes the handler idempotent and commutative, exactly what out-of-order
   * delivery demands, and exactly why the derived-event-id fallback in
   * `provider-event-id.ts` is survivable.
   */
  private async reconcileRefund(
    tx: PaymentsWriter,
    order: OrderSnapshot,
    event: TagadaWebhookEnvelope,
  ): Promise<void> {
    // Same hold as `applyFailed` and `applySettlement`, and for the same reason: reaching
    // REFUNDED or PARTIALLY_REFUNDED is a resolution of the discrepancy, and resolving it
    // is an operator's decision. Refusing here means the refunded total is not converged
    // while the hold stands — which is the conservative direction, because the operator is
    // already looking at this order and the next refund event reports Tagada's CUMULATIVE
    // total, so nothing is lost once the hold is lifted.
    if (this.isOperatorHeld(order, event)) {
      return;
    }

    if (event.refundedAmount === undefined) {
      this.logger.warn(
        { orderNumber: order.orderNumber, eventType: event.type },
        "Refund event carried no refundedAmount; nothing to reconcile",
      );
      return;
    }

    const refundedAtProvider: Minor = toMinor(event.refundedAmount);

    if (refundedAtProvider <= order.refundedTotal) {
      // We already know about at least this much. Nothing to do.
      return;
    }

    const delta = subtract(refundedAtProvider, order.refundedTotal);

    await tx.addRefundedTotal(order.id, delta);

    const payment =
      event.paymentId === undefined
        ? await tx.findRefundablePaymentForOrder(order.id)
        : await tx.findPaymentByProviderId(event.paymentId);

    if (payment !== null) {
      await tx.recordRefund({
        paymentId: payment.id,
        orderId: order.id,
        amount: delta,
        currency: order.currency,
        reason: "OTHER",
        status: "SUCCEEDED",
        providerRefundId: null,
        note: "Recorded from a TagadaPay refund event (issued outside the API)",
        actorId: null,
      });
    }

    const target = refundedAtProvider >= order.grandTotal ? "REFUNDED" : "PARTIALLY_REFUNDED";

    if (!isRedundantTransition(order.status, target)) {
      this.orderState.assertTransition(order.status, target);
      await tx.setOrderStatus(order.id, target);
    }

    await tx.appendOrderEvent({
      orderId: order.id,
      type: "refund.reconciled",
      message: `Refund of ${delta} ${order.currency} recorded from TagadaPay`,
      isInternal: true,
    });

    await tx.enqueue("email", {
      templateKey: "refund-confirmation",
      orderId: order.id,
      orderNumber: order.orderNumber,
      locale: order.locale,
      recipient: order.email,
      amount: delta,
      currency: order.currency,
    });
  }

  // -------------------------------------------------------------------------
  // Correlation
  // -------------------------------------------------------------------------

  /**
   * Find our order for an inbound Tagada event (§3.2).
   *
   * Three keys, tried in a fixed order, first hit wins:
   *
   *   1. `checkoutToken` — persisted before the customer ever reaches the payment page,
   *      so it cannot lose a race with the webhook.
   *   2. `cartToken` — our own order UUID, round-tripped. Independent of anything Tagada
   *      mints, so it survives a null-scraped or absent `checkoutToken`.
   *   3. `orderId` — Tagada's own, matched against the column we backfill. The only field
   *      guaranteed present on a `Payment`, so it is what later payment-scoped events
   *      carry.
   *
   * Nothing in the SDK types proves any of the three appears in a CRM body (§0 E7, E8).
   * The design needs only ONE of three to survive, and rank 2 is a value we mint
   * ourselves.
   */
  private async resolveOrder(
    tx: PaymentsWriter,
    event: TagadaWebhookEnvelope,
  ): Promise<OrderSnapshot | null> {
    const references: ProviderOrderReference[] = [];

    if (event.checkoutToken !== undefined) {
      references.push({ kind: "checkoutToken", id: event.checkoutToken });
    }
    if (event.cartToken !== undefined) {
      references.push({ kind: "cartToken", id: event.cartToken });
    }
    if (event.orderId !== undefined) {
      references.push({ kind: "providerOrderId", id: event.orderId });
    }

    for (const reference of references) {
      const order = await tx.findOrderByProviderReference(reference);
      if (order !== null) {
        return order;
      }
    }

    // Not an error and not a 4xx. Tagada sends whatever the store is subscribed to,
    // including events for checkouts we did not originate; a non-2xx would put those in a
    // retry loop forever.
    this.logger.warn(
      {
        eventType: event.type,
        checkoutToken: event.checkoutToken ?? null,
        cartToken: event.cartToken ?? null,
        orderId: event.orderId ?? null,
      },
      "TagadaPay event could not be matched to an order",
    );

    return null;
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  /**
   * PAYMENT_MISMATCH IS AN OPERATOR-ONLY HOLD. NO AUTOMATED HANDLER MAY LEAVE IT.
   *
   * A webhook may put an order INTO PAYMENT_MISMATCH; only a human may take it out
   * (contract §6.3). Every handler on this class asks this question first, and the answer
   * is the same for all of them, which is why it is one predicate and not three copies.
   *
   * WHY IT CANNOT LIVE IN `isRedundantTransition`, which is where the enforcement for the
   * PAID edge sits. That function is shared with `PaymentsService.refundOrder` — the
   * OPERATOR-driven path. Generalising its `target === "PAID" && current ===
   * "PAYMENT_MISMATCH"` clause to "any target" would silently stop an operator's own
   * refund of a held order from moving its status, which is the exact action the hold
   * exists to enable. "Legal" and "legal for a webhook to do" are different questions;
   * `isRedundantTransition` answers the first, this answers the second, and only the
   * webhook plane asks it.
   *
   * WHAT WAS ACTUALLY BROKEN, because the gap was not theoretical. `ORDER_STATUS_TRANSITIONS`
   * legalises PAYMENT_MISMATCH -> FAILED / REFUNDED / PARTIALLY_REFUNDED / CANCELLED, and
   * `isRedundantTransition` blocked only the PAID edge. So an ordinary vendor retry — a
   * `payment/failed`, `payment/rejected` or `order/failed` landing after the mismatch —
   * passed both gates, set the order FAILED, and called `releaseReservationsForOrder`.
   * That is the precise inverse of `applyMismatch`'s documented invariant: money may well
   * have moved, so the stock STAYS RESERVED AND HELD. One later failure event erased the
   * flag, dropped the hold, and emailed the customer "payment failed" for an order the
   * provider may have charged.
   *
   * The event is still ACKed and its dedupe row still commits: it was genuinely delivered
   * and genuinely seen, and rolling back would only make TagadaPay redeliver something we
   * will keep refusing. `warn`, not an alert — `applyMismatch` already paged when the hold
   * was placed, and paging again per retry is how an alert channel gets muted.
   */
  private isOperatorHeld(order: OrderSnapshot, event: TagadaWebhookEnvelope): boolean {
    if (order.status !== "PAYMENT_MISMATCH") {
      return false;
    }

    this.logger.warn(
      { orderNumber: order.orderNumber, eventType: event.type },
      "Event ignored; order is in PAYMENT_MISMATCH and only an operator may resolve it",
    );

    return true;
  }

  /**
   * Write the settlement row into the payment ledger.
   *
   * `startCheckout` records the attempt before a Tagada payment id exists, so the row it
   * created has `providerPaymentId: null` and cannot be found by provider id. This writes
   * the settlement row keyed on that id — the one identifier every later Tagada event
   * carries — as a single INSERT-OR-UPDATE. See `upsertSettlementPayment` on the port for
   * why the atomicity is the requirement rather than an optimisation.
   *
   * Without a `paymentId` there is nothing to key a row on; the order event and (on
   * mismatch) the alert carry the record instead. A payment row with a null provider id
   * cannot be reconciled against Tagada later, so writing one would be worse than not.
   */
  private async recordSettlementPayment(
    tx: PaymentsWriter,
    order: OrderSnapshot,
    event: TagadaWebhookEnvelope,
    status: "SUCCEEDED",
    amount: Minor,
    currency: CurrencyCode,
  ): Promise<void> {
    const providerPaymentId = event.paymentId;

    if (providerPaymentId === undefined) {
      this.logger.warn(
        { orderNumber: order.orderNumber, eventType: event.type },
        "Settlement event carried no paymentId; no payment row written",
      );
      return;
    }

    // ONE statement, insert-or-update. This used to be
    // `findPaymentByProviderId` -> (null) -> `recordPaymentAttempt` -> update, and that
    // check-then-insert was not atomic: TagadaPay delivers `payment/succeeded` and
    // `order/paid` for the SAME settlement concurrently, both carrying this same
    // `paymentId`, so both read null and both inserted. The loser hit P2002 on
    // `payment.providerPaymentId`, and because `runOnceForEvent` maps only
    // ProviderEvent unique violations to "duplicate" — by design, so that a genuine
    // duplicate-refund P2002 is not swallowed — it escaped as a 500 on a delivery whose
    // signature was perfectly valid. A 5xx here is the retry storm the controller's own
    // contract forbids.
    await tx.upsertSettlementPayment({
      orderId: order.id,
      amount,
      currency,
      status,
      providerPaymentId,
      cardBrand: event.card?.brand ?? null,
      cardLast4: event.card?.last4 ?? null,
      capturedAt: this.eventTime(event),
    });
  }

  /**
   * When the event says it happened.
   *
   * Falls back to "now" only when the payload carries no timestamp at all — which the SDK
   * cannot rule out (§0 E7). A settlement time of "now" is off by at most the delivery
   * latency, whereas refusing the event entirely would strand a genuinely paid order.
   */
  private eventTime(event: TagadaWebhookEnvelope): Date {
    const stamp = event.occurredAt ?? event.createdAt;
    return stamp === undefined ? new Date() : new Date(stamp);
  }
}
