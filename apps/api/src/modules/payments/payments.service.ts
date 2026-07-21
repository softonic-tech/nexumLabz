import { Inject, Injectable } from "@nestjs/common";
import type { ServerEnv } from "@nexum/config";
import type { CurrencyCode, Minor, OrderStatus, RefundReason } from "@nexum/contracts";
import { add, subtract, sum, multiply, ZERO } from "@nexum/money";
import type { Logger } from "@nexum/observability";
import { createHash } from "node:crypto";
import type Stripe from "stripe";

import { SERVER_CONFIG } from "../config/config.module";
import { LOGGER } from "../observability/logger.module";
import type { RefundRequest, RefundResponse, StartCheckoutResponse } from "./dto/payments.dto";
import {
  ORDER_STATE_PORT,
  isRedundantTransition,
  type OrderStatePort,
} from "./order-state.port";
import {
  CheckoutSessionUrlMissingError,
  CheckoutTotalMismatchError,
  NoRefundablePaymentError,
  OrderNotFoundError,
  OrderNotPayableError,
  OrderNotRefundableError,
  RefundAmountInvalidError,
  RefundExceedsRefundableError,
} from "./payments.errors";
import {
  PAYMENTS_REPOSITORY,
  type OrderLineSnapshot,
  type OrderSnapshot,
  type PaymentsRepository,
} from "./repository/payments.repository";
import { STRIPE_GATEWAY, type StripeGateway } from "./stripe/stripe.gateway";

/** Orders in these states may still open a Checkout session. */
const PAYABLE_STATUSES: readonly OrderStatus[] = ["PENDING", "AWAITING_PAYMENT"];

/** Orders in these states have money that can be given back. */
const REFUNDABLE_STATUSES: readonly OrderStatus[] = [
  "PAID",
  "FULFILLING",
  "SHIPPED",
  "DELIVERED",
  "PARTIALLY_REFUNDED",
];

/**
 * Stripe accepts only three refund reasons. Ours is a richer vocabulary
 * (WITHDRAWAL_RIGHT, DAMAGED, …) that matters for EU returns reporting, so the
 * domain reason is preserved in metadata and only the coarse one is sent.
 */
const STRIPE_REFUND_REASON: Readonly<
  Record<RefundReason, Stripe.RefundCreateParams.Reason>
> = {
  REQUESTED_BY_CUSTOMER: "requested_by_customer",
  DUPLICATE: "duplicate",
  FRAUDULENT: "fraudulent",
  WITHDRAWAL_RIGHT: "requested_by_customer",
  DAMAGED: "requested_by_customer",
  OTHER: "requested_by_customer",
};

/** Checkout sessions expire so abandoned ones stop holding a payment window open. */
const CHECKOUT_TTL_SECONDS = 60 * 60;

@Injectable()
export class PaymentsService {
  constructor(
    @Inject(PAYMENTS_REPOSITORY) private readonly repository: PaymentsRepository,
    @Inject(STRIPE_GATEWAY) private readonly stripe: StripeGateway,
    @Inject(ORDER_STATE_PORT) private readonly orderState: OrderStatePort,
    @Inject(SERVER_CONFIG) private readonly config: ServerEnv,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  // -------------------------------------------------------------------------
  // Checkout
  // -------------------------------------------------------------------------

  /**
   * Open a Stripe-hosted Checkout session for an existing order.
   *
   * THE AMOUNT COMES FROM THE ORDER ROW. The only input is an order id; there is
   * no code path by which a caller-supplied figure can influence what is
   * charged. The line items are rebuilt from the order's own snapshotted lines
   * and then reconciled against the stored `grandTotal` — if those two disagree
   * we refuse to charge at all rather than pick one.
   */
  async startCheckout(orderId: string): Promise<StartCheckoutResponse> {
    const order = await this.repository.findOrderById(orderId);
    if (order === null) {
      throw new OrderNotFoundError(orderId);
    }

    if (!PAYABLE_STATUSES.includes(order.status)) {
      throw new OrderNotPayableError(order.status, order.orderNumber);
    }

    const lines = await this.repository.findOrderLines(order.id);
    const lineItems = this.buildLineItems(order, lines);

    // The invariant: what Stripe will charge must equal what we stored.
    const chargedTotal = this.chargedTotal(order, lines);
    if (chargedTotal !== order.grandTotal) {
      throw new CheckoutTotalMismatchError(
        chargedTotal,
        order.grandTotal,
        order.orderNumber,
      );
    }

    const discounts = await this.buildDiscounts(order);

    const params: Stripe.Checkout.SessionCreateParams = {
      mode: "payment",
      line_items: lineItems,
      customer_email: order.email,
      client_reference_id: order.id,
      locale: order.locale,
      // The browser returns to a PROCESSING screen that polls for status. It is
      // deliberately not a success page: an order becomes PAID only via webhook
      // (spec §9), and a client-side success redirect is forged in ten seconds.
      success_url: `${this.config.STOREFRONT_URL}/checkout/processing?order=${order.orderNumber}`,
      cancel_url: `${this.config.STOREFRONT_URL}/cart`,
      expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_TTL_SECONDS,
      // Our order totals are ALREADY VAT-inclusive and authoritative (net, tax
      // and gross are stored per line). Enabling Stripe Tax here would add tax
      // on top of tax-inclusive prices and overcharge every EU customer.
      automatic_tax: { enabled: false },
      metadata: this.orderMetadata(order),
      payment_intent_data: { metadata: this.orderMetadata(order) },
      ...(discounts === null ? {} : { discounts }),
    };

    const session = await this.stripe.createCheckoutSession(params, {
      // Derived from the order AND its total: a retry of the same attempt
      // reuses the session, but an order whose total legitimately changed gets
      // a fresh one instead of silently reusing a session for the old amount.
      idempotencyKey: this.idempotencyKey("checkout", order.id, order.grandTotal),
    });

    if (session.url === null) {
      throw new CheckoutSessionUrlMissingError(session.id);
    }

    await this.repository.runInTransaction(async (tx) => {
      await tx.linkCheckoutSession(order.id, session.id);

      await tx.recordPaymentAttempt({
        orderId: order.id,
        amount: order.grandTotal,
        currency: order.currency,
        status: "REQUIRES_PAYMENT_METHOD",
        stripePaymentIntentId: this.paymentIntentIdOf(session),
      });

      if (!isRedundantTransition(order.status, "AWAITING_PAYMENT")) {
        this.orderState.assertTransition(order.status, "AWAITING_PAYMENT");
        await tx.setOrderStatus(order.id, "AWAITING_PAYMENT");
      }

      await tx.appendOrderEvent({
        orderId: order.id,
        type: "checkout.session.created",
        message: `Stripe Checkout session ${session.id} opened for ${order.grandTotal} ${order.currency}`,
        isInternal: true,
      });
    });

    this.logger.info(
      { orderNumber: order.orderNumber, sessionId: session.id },
      "Checkout session created",
    );

    return { orderNumber: order.orderNumber, checkoutUrl: session.url };
  }

  // -------------------------------------------------------------------------
  // Refunds
  // -------------------------------------------------------------------------

  /**
   * Refund all or part of an order.
   *
   * The caller may PROPOSE an amount (a partial refund is a legitimate operator
   * decision) but the ceiling is computed here from the order row:
   * `grandTotal - refundedTotal`. Anything above it is rejected. Omitting the
   * amount refunds the whole remaining balance.
   *
   * ORDERING NOTE — deliberate, not accidental. Stripe is called BEFORE the
   * database transaction, because a network call must never be held inside an
   * open transaction (it would pin a connection for the duration of a
   * third-party outage). The exposure this creates — Stripe succeeds, our commit
   * fails — is bounded three ways: the Idempotency-Key makes a retry a no-op
   * rather than a second refund, the `refundedTotal <= grandTotal` CHECK
   * constraint makes an over-refund unrepresentable in the database, and the
   * nightly `stripe-reconcile` job alerts on any divergence it still finds.
   */
  async refundOrder(
    orderId: string,
    request: RefundRequest,
    actorId: string | null,
  ): Promise<RefundResponse> {
    const order = await this.repository.findOrderById(orderId);
    if (order === null) {
      throw new OrderNotFoundError(orderId);
    }

    if (!REFUNDABLE_STATUSES.includes(order.status)) {
      throw new OrderNotRefundableError(order.status, order.orderNumber);
    }

    const payment = await this.repository.findRefundablePaymentForOrder(order.id);
    if (payment === null || payment.stripePaymentIntentId === null) {
      throw new NoRefundablePaymentError(order.orderNumber);
    }

    const refundable = subtract(order.grandTotal, order.refundedTotal);
    const requested: Minor = request.amount ?? refundable;

    if (requested <= 0) {
      throw new RefundAmountInvalidError(requested);
    }

    if (requested > refundable) {
      throw new RefundExceedsRefundableError(requested, refundable);
    }

    const stripeRefund = await this.stripe.createRefund(
      {
        payment_intent: payment.stripePaymentIntentId,
        amount: requested,
        reason: STRIPE_REFUND_REASON[request.reason],
        metadata: {
          orderId: order.id,
          orderNumber: order.orderNumber,
          // Our finer-grained reason, preserved for EU returns reporting.
          nexumReason: request.reason,
        },
      },
      {
        // Includes the balance BEFORE this refund, so two deliberate identical
        // partial refunds get different keys (both go through, correctly) while
        // a retry of the same one collapses to a single refund.
        idempotencyKey: this.idempotencyKey(
          "refund",
          order.id,
          order.refundedTotal,
          requested,
        ),
      },
    );

    const refundedAfter = add(order.refundedTotal, requested);
    const targetStatus: OrderStatus =
      refundedAfter >= order.grandTotal ? "REFUNDED" : "PARTIALLY_REFUNDED";

    await this.repository.runInTransaction(async (tx) => {
      // Re-read under the transaction. A refund that raced with another one
      // must not be sized against a stale balance.
      const fresh = await tx.findOrderById(order.id);
      if (fresh === null) {
        throw new OrderNotFoundError(order.id);
      }

      const freshRefundable = subtract(fresh.grandTotal, fresh.refundedTotal);
      if (requested > freshRefundable) {
        throw new RefundExceedsRefundableError(requested, freshRefundable);
      }

      await tx.recordRefund({
        paymentId: payment.id,
        orderId: order.id,
        amount: requested,
        currency: order.currency,
        reason: request.reason,
        status: "SUCCEEDED",
        stripeRefundId: stripeRefund.id,
        note: request.note ?? null,
        actorId,
      });

      await tx.addRefundedTotal(order.id, requested);

      if (!isRedundantTransition(fresh.status, targetStatus)) {
        this.orderState.assertTransition(fresh.status, targetStatus);
        await tx.setOrderStatus(order.id, targetStatus);
      }

      await tx.appendOrderEvent({
        orderId: order.id,
        type: "refund.succeeded",
        message: `Refunded ${requested} ${order.currency} (${request.reason})`,
        isInternal: false,
      });

      // Both the customer email and any restocking are queued, never done
      // inline — spec §10 requires email idempotent per (orderId, templateKey)
      // and driven by pg-boss with retry/backoff.
      await tx.enqueue("email", {
        templateKey: "refund-confirmation",
        orderId: order.id,
        orderNumber: order.orderNumber,
        locale: order.locale,
        recipient: order.email,
        amount: requested,
        currency: order.currency,
      });

      if (request.restockVariantIds.length > 0) {
        await tx.enqueue("order-fulfilment", {
          action: "restock",
          orderId: order.id,
          variantIds: [...request.restockVariantIds],
        });
      }
    });

    this.logger.info(
      {
        orderNumber: order.orderNumber,
        amount: requested,
        stripeRefundId: stripeRefund.id,
      },
      "Refund issued",
    );

    return {
      refundId: stripeRefund.id,
      orderNumber: order.orderNumber,
      amount: requested,
      currency: order.currency,
      reason: request.reason,
      remainingRefundable: subtract(order.grandTotal, refundedAfter),
    };
  }

  // -------------------------------------------------------------------------
  // Status
  // -------------------------------------------------------------------------

  /**
   * Backs the "processing" screen the browser lands on after Stripe. Polling
   * this is what replaces trusting a success redirect.
   */
  async getOrderPaymentStatus(orderNumber: string): Promise<{
    orderNumber: string;
    status: OrderStatus;
    isPaid: boolean;
    isTerminal: boolean;
  }> {
    const order = await this.repository.findOrderByNumber(orderNumber);
    if (order === null) {
      throw new OrderNotFoundError(orderNumber);
    }

    const TERMINAL: readonly OrderStatus[] = [
      "CANCELLED",
      "REFUNDED",
      "FAILED",
      "DELIVERED",
    ];

    return {
      orderNumber: order.orderNumber,
      status: order.status,
      isPaid: !PAYABLE_STATUSES.includes(order.status) && order.status !== "FAILED",
      isTerminal: TERMINAL.includes(order.status),
    };
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  private buildLineItems(
    order: OrderSnapshot,
    lines: readonly OrderLineSnapshot[],
  ): Stripe.Checkout.SessionCreateParams.LineItem[] {
    const currency = order.currency.toLowerCase();

    const items: Stripe.Checkout.SessionCreateParams.LineItem[] = lines.map(
      (line): Stripe.Checkout.SessionCreateParams.LineItem => ({
        quantity: line.quantity,
        price_data: {
          currency,
          unit_amount: line.unitPriceGross,
          product_data: {
            name:
              line.variantName === null
                ? line.productName
                : `${line.productName} — ${line.variantName}`,
            metadata: { sku: line.sku },
            ...(line.imageUrl === null ? {} : { images: [line.imageUrl] }),
          },
        },
      }),
    );

    if (order.shippingTotal > 0) {
      items.push({
        quantity: 1,
        price_data: {
          currency,
          unit_amount: order.shippingTotal,
          product_data: { name: "Shipping", metadata: { kind: "shipping" } },
        },
      });
    }

    return items;
  }

  /**
   * What Stripe will actually charge, recomputed from the same numbers used to
   * build the line items. Compared against the stored grand total so a data
   * inconsistency surfaces BEFORE a card is touched, not after.
   */
  private chargedTotal(
    order: OrderSnapshot,
    lines: readonly OrderLineSnapshot[],
  ): Minor {
    const lineTotal = sum(
      lines.map((line) => multiply(line.unitPriceGross, line.quantity)),
    );

    return subtract(add(lineTotal, order.shippingTotal), order.discountTotal);
  }

  /**
   * An order-level discount becomes a one-off Stripe coupon.
   *
   * It cannot be folded into per-line `unit_amount` values without re-deriving
   * and re-rounding every line, which is precisely how a total drifts by a cent
   * from the invoice we already stored.
   */
  private async buildDiscounts(
    order: OrderSnapshot,
  ): Promise<Stripe.Checkout.SessionCreateParams.Discount[] | null> {
    if (order.discountTotal <= 0) {
      return null;
    }

    const coupon = await this.stripe.createOneOffCoupon(
      {
        amount_off: order.discountTotal,
        currency: order.currency.toLowerCase(),
        duration: "once",
        name: `Order ${order.orderNumber}`,
        metadata: this.orderMetadata(order),
      },
      {
        idempotencyKey: this.idempotencyKey(
          "coupon",
          order.id,
          order.discountTotal,
        ),
      },
    );

    return [{ coupon: coupon.id }];
  }

  private orderMetadata(order: OrderSnapshot): Record<string, string> {
    // Stripe metadata values must be strings. These are what let an inbound
    // webhook find its way back to our order even if the local lookup by
    // session id has not been committed yet.
    return { orderId: order.id, orderNumber: order.orderNumber };
  }

  /**
   * A session's payment intent may be an id, an expanded object, or absent.
   * Narrowing rather than asserting keeps the union honest.
   */
  private paymentIntentIdOf(session: Stripe.Checkout.Session): string | null {
    const intent = session.payment_intent;

    if (intent === null || intent === undefined) {
      return null;
    }

    return typeof intent === "string" ? intent : intent.id;
  }

  /**
   * A deterministic Stripe Idempotency-Key.
   *
   * PROVISIONAL — see followUps. Spec §9 derives this from a row in the
   * `idempotency_record` table, which the IdempotencyModule owns and which this
   * pass may not write to. Deriving it deterministically from stable domain
   * facts gives the same guarantee for the retry case (identical inputs produce
   * an identical key, so Stripe collapses the duplicate); what it does not yet
   * give is the stored response snapshot for replaying a duplicate client
   * request.
   */
  private idempotencyKey(
    purpose: string,
    orderId: string,
    ...amounts: readonly Minor[]
  ): string {
    const material = [purpose, orderId, ...amounts.map(String)].join(":");
    return `nexum_${createHash("sha256").update(material).digest("hex").slice(0, 48)}`;
  }

  /** Exposed for the invariant test: an empty order charges nothing. */
  static readonly EMPTY_TOTAL: Minor = ZERO;

  /** Currency helper kept explicit so the lowercase conversion has one home. */
  static stripeCurrency(currency: CurrencyCode): string {
    return currency.toLowerCase();
  }
}
