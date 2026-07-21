import { Inject, Injectable } from "@nestjs/common";
import { type Minor, type OrderStatus, toMinor } from "@nexum/contracts";
import { subtract } from "@nexum/money";
import type { Logger } from "@nexum/observability";
import type Stripe from "stripe";

import { LOGGER } from "../observability/logger.module";
import {
  ORDER_STATE_PORT,
  isRedundantTransition,
  type OrderStatePort,
} from "./order-state.port";
import {
  PAYMENTS_REPOSITORY,
  type OrderSnapshot,
  type PaymentsRepository,
  type PaymentsWriter,
  type StripeOrderReference,
} from "./repository/payments.repository";

/**
 * What happened to one inbound event. Returned rather than logged-and-forgotten
 * so the controller can report it and the tests can assert on it.
 */
export type WebhookOutcome =
  | { readonly status: "applied"; readonly type: string }
  | { readonly status: "duplicate"; readonly type: string }
  | { readonly status: "ignored"; readonly type: string; readonly reason: string };

/** A unit of work to run inside the dedupe transaction. */
type EventHandler = (tx: PaymentsWriter) => Promise<void>;

@Injectable()
export class StripeWebhookService {
  constructor(
    @Inject(PAYMENTS_REPOSITORY) private readonly repository: PaymentsRepository,
    @Inject(ORDER_STATE_PORT) private readonly orderState: OrderStatePort,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /**
   * Apply one verified Stripe event, exactly once.
   *
   * IDEMPOTENCY IS STRUCTURAL, not a check. `runOnceForEvent` inserts the event
   * id and runs the handler in ONE transaction, so a duplicate delivery hits a
   * primary-key violation and the entire transaction rolls back. A
   * check-then-write would race against Stripe's own retries, which are
   * concurrent and aggressive.
   *
   * The handler does the minimum needed to record state and then ENQUEUES the
   * real work (emails, invoices, fulfilment). That is what keeps the ACK under a
   * second, which Stripe requires before it starts retrying.
   */
  async handleEvent(event: Stripe.Event): Promise<WebhookOutcome> {
    const handler = this.resolveHandler(event);

    if (handler === null) {
      // Not an error. Stripe sends whatever the account is subscribed to, and a
      // 200 on an unhandled type stops it retrying forever.
      return {
        status: "ignored",
        type: event.type,
        reason: "No handler registered for this event type",
      };
    }

    const applied = await this.repository.runOnceForEvent(
      { id: event.id, type: event.type },
      handler,
    );

    if (!applied) {
      this.logger.info(
        { eventId: event.id, eventType: event.type },
        "Duplicate Stripe event ignored",
      );
      return { status: "duplicate", type: event.type };
    }

    return { status: "applied", type: event.type };
  }

  /**
   * Map an event to its handler.
   *
   * `Stripe.Event` is a DISCRIMINATED UNION, so switching on `event.type`
   * narrows `event.data.object` to the exact payload type — no casts, and an
   * event type that changes shape in a future API version becomes a compile
   * error rather than a runtime surprise.
   */
  private resolveHandler(event: Stripe.Event): EventHandler | null {
    switch (event.type) {
      // --- Checkout ---------------------------------------------------------
      case "checkout.session.completed": {
        const session = event.data.object;
        return async (tx) => {
          // `completed` does NOT mean paid. For asynchronous methods the
          // session completes with payment_status "unpaid" and settles later
          // via async_payment_succeeded. Treating completion as payment is how
          // an unpaid order ships.
          if (session.payment_status === "unpaid") {
            await this.noteEvent(
              tx,
              session,
              "checkout.session.completed",
              "Checkout completed; awaiting asynchronous payment",
            );
            return;
          }
          await this.applyPaid(tx, session, this.eventTime(event));
        };
      }

      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object;
        return async (tx) => {
          await this.applyPaid(tx, session, this.eventTime(event));
        };
      }

      case "checkout.session.async_payment_failed": {
        const session = event.data.object;
        return async (tx) => {
          await this.applyFailed(tx, session, null, "Asynchronous payment failed");
        };
      }

      // --- Payment intents --------------------------------------------------
      case "payment_intent.succeeded": {
        const intent = event.data.object;
        return async (tx) => {
          await tx.updatePaymentByIntentId({
            stripePaymentIntentId: intent.id,
            status: "SUCCEEDED",
            stripeChargeId: this.chargeIdOf(intent),
            cardBrand: this.cardOf(intent).brand,
            cardLast4: this.cardOf(intent).last4,
            failureCode: null,
            failureMessage: null,
            capturedAt: this.eventTime(event),
          });

          await this.applyPaid(tx, intent, this.eventTime(event));
        };
      }

      case "payment_intent.payment_failed": {
        const intent = event.data.object;
        return async (tx) => {
          const error = intent.last_payment_error;

          await tx.updatePaymentByIntentId({
            stripePaymentIntentId: intent.id,
            status: "FAILED",
            stripeChargeId: this.chargeIdOf(intent),
            cardBrand: null,
            cardLast4: null,
            failureCode: error?.code ?? null,
            failureMessage: error?.message ?? null,
            capturedAt: null,
          });

          await this.applyFailed(
            tx,
            intent,
            error?.code ?? null,
            error?.message ?? "Payment failed",
          );
        };
      }

      case "payment_intent.canceled": {
        const intent = event.data.object;
        return async (tx) => {
          await tx.updatePaymentByIntentId({
            stripePaymentIntentId: intent.id,
            status: "CANCELLED",
            stripeChargeId: this.chargeIdOf(intent),
            cardBrand: null,
            cardLast4: null,
            failureCode: intent.cancellation_reason ?? null,
            failureMessage: null,
            capturedAt: null,
          });

          await this.applyCancelled(tx, intent);
        };
      }

      case "payment_intent.requires_action": {
        const intent = event.data.object;
        return async (tx) => {
          await this.applyRequiresAction(tx, intent);
        };
      }

      // --- Refunds ----------------------------------------------------------
      case "charge.refunded": {
        const charge = event.data.object;
        return async (tx) => {
          await this.reconcileRefund(tx, charge);
        };
      }

      // --- Disputes ---------------------------------------------------------
      case "charge.dispute.created": {
        const dispute = event.data.object;
        return async (tx) => {
          await this.applyDispute(tx, dispute, false);
        };
      }

      case "charge.dispute.closed": {
        const dispute = event.data.object;
        return async (tx) => {
          await this.applyDispute(tx, dispute, true);
        };
      }

      // --- Catalog drift ----------------------------------------------------
      // Spec §9: inbound catalog events are DRIFT DETECTION ONLY, never truth.
      // Our database is the source of truth for the catalog; a Stripe-side edit
      // is an anomaly to surface, not a change to import. Applying it would
      // create a feedback loop with the outbound sync.
      case "product.updated":
      case "price.updated": {
        const object = event.data.object;
        return async (tx) => {
          await tx.enqueue("stripe-sync", {
            action: "drift-check",
            stripeObjectId: object.id,
            stripeObjectType: object.object,
            detectedAt: new Date().toISOString(),
          });

          this.logger.warn(
            { stripeObjectId: object.id, eventType: event.type },
            "Stripe-side catalog change detected; queued for drift check (not applied)",
          );
        };
      }

      default:
        return null;
    }
  }

  // -------------------------------------------------------------------------
  // State applications
  // -------------------------------------------------------------------------

  private async applyPaid(
    tx: PaymentsWriter,
    object: Stripe.Checkout.Session | Stripe.PaymentIntent,
    occurredAt: Date,
  ): Promise<void> {
    const order = await this.resolveOrder(tx, object);
    if (order === null) {
      return;
    }

    // Out-of-order and duplicate-intent deliveries both land here:
    // checkout.session.completed and payment_intent.succeeded carry DIFFERENT
    // event ids, so the dedupe table does not collapse them — the second one
    // must be recognised as redundant rather than throwing PAID -> PAID.
    if (isRedundantTransition(order.status, "PAID")) {
      this.logger.info(
        { orderNumber: order.orderNumber, status: order.status },
        "Paid event ignored; order already settled",
      );
      return;
    }

    this.orderState.assertTransition(order.status, "PAID");
    await tx.markOrderPaid(order.id, occurredAt);

    // The sale is confirmed, so the reserved stock leaves for good — decremented
    // in THIS transaction so the stock movement is atomic with PAID and can
    // never be lost to a rollback (spec §4). Idempotent, so an out-of-order
    // re-delivery cannot double-decrement.
    await tx.commitReservationsForOrder(order.id);

    await tx.appendOrderEvent({
      orderId: order.id,
      type: "payment.succeeded",
      message: `Payment confirmed for ${order.grandTotal} ${order.currency}`,
      isInternal: false,
    });

    // Everything expensive is queued. The webhook ACKs in milliseconds; the
    // worker does the work with retry and a DLQ behind it.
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

    // Gap-free invoice numbers are allocated at PAID ONLY (spec §13). The
    // sequence belongs to the invoices module; this is the trigger.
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

  private async applyFailed(
    tx: PaymentsWriter,
    object: Stripe.Checkout.Session | Stripe.PaymentIntent,
    failureCode: string | null,
    failureMessage: string,
  ): Promise<void> {
    const order = await this.resolveOrder(tx, object);
    if (order === null) {
      return;
    }

    if (isRedundantTransition(order.status, "FAILED")) {
      this.logger.info(
        { orderNumber: order.orderNumber, status: order.status },
        "Failure event ignored; order already settled",
      );
      return;
    }

    this.orderState.assertTransition(order.status, "FAILED");
    await tx.setOrderStatus(order.id, "FAILED");

    // The payment failed, so the stock this order was holding returns to the
    // shelf in the same transaction — otherwise an abandoned failed checkout
    // withholds inventory until the TTL cron eventually reaps it.
    await tx.releaseReservationsForOrder(order.id);

    await tx.appendOrderEvent({
      orderId: order.id,
      type: "payment.failed",
      message: failureCode === null ? failureMessage : `${failureCode}: ${failureMessage}`,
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

  private async applyCancelled(
    tx: PaymentsWriter,
    intent: Stripe.PaymentIntent,
  ): Promise<void> {
    const order = await this.resolveOrder(tx, intent);
    if (order === null) {
      return;
    }

    if (isRedundantTransition(order.status, "CANCELLED")) {
      return;
    }

    // A SETTLED order must never be cancelled by a payment-intent event.
    //
    // Note this is NOT the same question as "is PAID -> CANCELLED a legal
    // transition" — it is, because an operator may legitimately cancel a paid
    // order, and the shared transition table says so. What is illegitimate is
    // this PARTICULAR cause: an order can have several payment attempts, so a
    // `payment_intent.canceled` for the abandoned first attempt says nothing
    // about the second one that actually paid. Deferring to the transition
    // table alone would let a stale event cancel a paid order, which is exactly
    // the coercion the state machine exists to prevent.
    const SETTLED: readonly OrderStatus[] = [
      "PAID",
      "FULFILLING",
      "SHIPPED",
      "DELIVERED",
      "REFUNDED",
      "PARTIALLY_REFUNDED",
    ];

    if (SETTLED.includes(order.status)) {
      this.logger.info(
        { orderNumber: order.orderNumber, status: order.status },
        "Payment-intent cancellation ignored; order already settled by another attempt",
      );

      await tx.appendOrderEvent({
        orderId: order.id,
        type: "payment.canceled.ignored",
        message: `Stale payment_intent.canceled ignored; order is ${order.status}`,
        isInternal: true,
      });

      return;
    }

    this.orderState.assertTransition(order.status, "CANCELLED");
    await tx.setOrderStatus(order.id, "CANCELLED");

    // Cancelled before payment: give the held stock back in the same
    // transaction.
    await tx.releaseReservationsForOrder(order.id);

    await tx.appendOrderEvent({
      orderId: order.id,
      type: "payment.canceled",
      message: "Payment intent cancelled",
      isInternal: false,
    });

    await tx.enqueue("email", {
      templateKey: "order-cancelled",
      orderId: order.id,
      orderNumber: order.orderNumber,
      locale: order.locale,
      recipient: order.email,
    });
  }

  /**
   * SCA / 3-D Secure. Stripe owns the authentication round trip; this handler
   * only ACKNOWLEDGES that it is in progress.
   *
   * The order deliberately stays AWAITING_PAYMENT — it is NOT paid until a
   * subsequent `payment_intent.succeeded` — so there is no status transition and
   * the polled status endpoint keeps returning `isPaid: false`, which is exactly
   * what the post-Stripe "processing" screen should show while the buyer
   * authenticates. What was missing before was any acknowledgement at all: an
   * SCA order that entered `requires_action` looked identical to one that never
   * started. Recording `REQUIRES_ACTION` on the payment row and an event on the
   * timeline closes that gap without prematurely settling anything.
   *
   * No side effects are enqueued: emails, invoices and fulfilment are the
   * business of the eventual settlement event, not of an outstanding
   * authentication.
   */
  private async applyRequiresAction(
    tx: PaymentsWriter,
    intent: Stripe.PaymentIntent,
  ): Promise<void> {
    await tx.updatePaymentByIntentId({
      stripePaymentIntentId: intent.id,
      status: "REQUIRES_ACTION",
      stripeChargeId: this.chargeIdOf(intent),
      cardBrand: null,
      cardLast4: null,
      failureCode: null,
      failureMessage: null,
      capturedAt: null,
    });

    const order = await this.resolveOrder(tx, intent);
    if (order === null) {
      return;
    }

    await tx.appendOrderEvent({
      orderId: order.id,
      type: "payment.requires_action",
      message: "Awaiting customer authentication (3-D Secure)",
      isInternal: true,
    });
  }

  /**
   * Converge our refunded total with Stripe's.
   *
   * `charge.refunded` fires for refunds WE issued (already recorded by
   * PaymentsService) and for refunds an operator issued directly in the Stripe
   * dashboard. Rather than trying to tell them apart, this compares the totals
   * and records only the DIFFERENCE — which makes the handler idempotent and
   * commutative, exactly what out-of-order delivery demands.
   */
  private async reconcileRefund(
    tx: PaymentsWriter,
    charge: Stripe.Charge,
  ): Promise<void> {
    const order = await this.resolveOrder(tx, charge);
    if (order === null) {
      return;
    }

    const refundedAtStripe: Minor = toMinor(charge.amount_refunded);

    if (refundedAtStripe <= order.refundedTotal) {
      // We already know about at least this much. Nothing to do.
      return;
    }

    const delta = subtract(refundedAtStripe, order.refundedTotal);
    const payment = await tx.findPaymentByIntentId(this.intentIdOf(charge) ?? "");

    await tx.addRefundedTotal(order.id, delta);

    if (payment !== null) {
      await tx.recordRefund({
        paymentId: payment.id,
        orderId: order.id,
        amount: delta,
        currency: order.currency,
        reason: "OTHER",
        status: "SUCCEEDED",
        stripeRefundId: null,
        note: "Recorded from Stripe charge.refunded (issued outside the API)",
        actorId: null,
      });
    }

    const target = refundedAtStripe >= order.grandTotal ? "REFUNDED" : "PARTIALLY_REFUNDED";

    if (!isRedundantTransition(order.status, target)) {
      this.orderState.assertTransition(order.status, target);
      await tx.setOrderStatus(order.id, target);
    }

    await tx.appendOrderEvent({
      orderId: order.id,
      type: "refund.reconciled",
      message: `Refund of ${delta} ${order.currency} recorded from Stripe`,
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

  private async applyDispute(
    tx: PaymentsWriter,
    dispute: Stripe.Dispute,
    closed: boolean,
  ): Promise<void> {
    const chargeId = typeof dispute.charge === "string" ? dispute.charge : dispute.charge.id;

    const order = await tx.findOrderByStripeReference({ kind: "charge", id: chargeId });
    if (order === null) {
      this.logger.warn(
        { stripeDisputeId: dispute.id, chargeId },
        "Dispute received for an unknown charge",
      );
      return;
    }

    const dueBy = dispute.evidence_details?.due_by ?? null;

    await tx.recordDispute({
      orderId: order.id,
      stripeDisputeId: dispute.id,
      status: dispute.status,
      reason: dispute.reason,
      amount: toMinor(dispute.amount),
      currency: dispute.currency.toUpperCase(),
      evidenceDueBy: dueBy === null ? null : new Date(dueBy * 1000),
      closedAt: closed ? new Date() : null,
    });

    await tx.appendOrderEvent({
      orderId: order.id,
      type: closed ? "dispute.closed" : "dispute.created",
      message: `Chargeback ${dispute.id} (${dispute.reason}) is ${dispute.status}`,
      isInternal: true,
    });

    // Card networks time-box evidence submission; a missed deadline is an
    // automatic loss, so this alerts rather than merely recording.
    await tx.enqueue("notifications", {
      kind: closed ? "dispute-closed" : "dispute-opened",
      orderId: order.id,
      orderNumber: order.orderNumber,
      stripeDisputeId: dispute.id,
      evidenceDueBy: dueBy === null ? null : new Date(dueBy * 1000).toISOString(),
    });
  }

  // -------------------------------------------------------------------------
  // Narrowing helpers — no casts anywhere below.
  // -------------------------------------------------------------------------

  /**
   * Find our order for an inbound Stripe object.
   *
   * Metadata first: we set `orderId` on every session and payment intent we
   * create, so it is the most direct link and survives the case where the local
   * `stripeCheckoutSessionId` write has not landed yet. The id-based lookups are
   * the fallback for objects created outside our API.
   */
  private async resolveOrder(
    tx: PaymentsWriter,
    object: Stripe.Checkout.Session | Stripe.PaymentIntent | Stripe.Charge,
  ): Promise<OrderSnapshot | null> {
    const references: StripeOrderReference[] = [];

    const orderId = object.metadata?.["orderId"];
    if (orderId !== undefined && orderId.length > 0) {
      references.push({ kind: "orderId", id: orderId });
    }

    switch (object.object) {
      case "checkout.session":
        references.push({ kind: "checkoutSession", id: object.id });
        break;
      case "payment_intent":
        references.push({ kind: "paymentIntent", id: object.id });
        break;
      case "charge": {
        references.push({ kind: "charge", id: object.id });
        const intentId = this.intentIdOf(object);
        if (intentId !== null) {
          references.push({ kind: "paymentIntent", id: intentId });
        }
        break;
      }
    }

    for (const reference of references) {
      const order = await tx.findOrderByStripeReference(reference);
      if (order !== null) {
        return order;
      }
    }

    this.logger.warn(
      { stripeObjectId: object.id, stripeObjectType: object.object },
      "Stripe event could not be matched to an order",
    );

    return null;
  }

  private async noteEvent(
    tx: PaymentsWriter,
    object: Stripe.Checkout.Session | Stripe.PaymentIntent,
    type: string,
    message: string,
  ): Promise<void> {
    const order = await this.resolveOrder(tx, object);
    if (order === null) {
      return;
    }
    await tx.appendOrderEvent({ orderId: order.id, type, message, isInternal: true });
  }

  /** `latest_charge` is `string | Charge | null` — narrowed, never asserted. */
  private chargeIdOf(intent: Stripe.PaymentIntent): string | null {
    const charge = intent.latest_charge;
    if (charge === null || charge === undefined) {
      return null;
    }
    return typeof charge === "string" ? charge : charge.id;
  }

  private intentIdOf(charge: Stripe.Charge): string | null {
    const intent = charge.payment_intent;
    if (intent === null || intent === undefined) {
      return null;
    }
    return typeof intent === "string" ? intent : intent.id;
  }

  /**
   * Card display metadata, available only when the charge came back expanded.
   * Returns nulls otherwise rather than making a second API call — the webhook
   * has a sub-second budget.
   */
  private cardOf(intent: Stripe.PaymentIntent): {
    brand: string | null;
    last4: string | null;
  } {
    const charge = intent.latest_charge;

    if (charge === null || charge === undefined || typeof charge === "string") {
      return { brand: null, last4: null };
    }

    const card = charge.payment_method_details?.card;

    return {
      brand: card?.brand ?? null,
      last4: card?.last4 ?? null,
    };
  }

  private eventTime(event: Stripe.Event): Date {
    return new Date(event.created * 1000);
  }
}
