import "reflect-metadata";
import { createLogger } from "@nexum/observability";
import { buildSignedStripeEvent } from "@nexum/testing";
import type Stripe from "stripe";
import { beforeEach, describe, expect, it } from "vitest";

import { TransitionTableOrderState } from "./order-state.port";
import { StripeWebhookService } from "./stripe-webhook.service";
import {
  FakePaymentsRepository,
  FakeStripeGateway,
  orderLine,
  orderSnapshot,
  paymentSnapshot,
} from "./testing/payments.fakes";

/**
 * The reservation lifecycle the Stripe webhook drives (issue SEV2 — reserve at
 * checkout, decrement at sale, release on failure). Kept in its own file so it
 * does not collide with the existing webhook suite: it asserts only the stock
 * side effects that the PAID / FAILED / CANCELLED transitions now carry.
 */

const SECRET = "whsec_test_secret_for_unit_tests_only";
const ORDER_ID = "11111111-1111-4111-8111-111111111111";

let repository: FakePaymentsRepository;
let gateway: FakeStripeGateway;
let service: StripeWebhookService;

beforeEach(() => {
  repository = new FakePaymentsRepository();
  gateway = new FakeStripeGateway(SECRET);
  service = new StripeWebhookService(
    repository,
    new TransitionTableOrderState(),
    createLogger({ level: "silent", nodeEnv: "test", serviceName: "api" }),
  );
});

function event(
  type: string,
  data: Readonly<Record<string, unknown>>,
  id: string,
): Stripe.Event {
  const signed = buildSignedStripeEvent({ type, data, secret: SECRET, id });
  return gateway.constructWebhookEvent(signed.payload, signed.signature);
}

function seedAwaitingOrder(): void {
  repository.seedOrder(
    orderSnapshot({ id: ORDER_ID, status: "AWAITING_PAYMENT" }),
    [orderLine()],
  );
  repository.seedPayment(
    paymentSnapshot({
      orderId: ORDER_ID,
      status: "PROCESSING",
      stripePaymentIntentId: "pi_test_intent",
      stripeChargeId: "ch_test_charge",
    }),
  );
}

describe("stock reservations over the webhook", () => {
  it("converts the order's reservations to a sale exactly once when it is paid", async () => {
    seedAwaitingOrder();

    const paid = event(
      "checkout.session.completed",
      {
        id: "cs_test_session",
        object: "checkout.session",
        metadata: { orderId: ORDER_ID },
        payment_status: "paid",
        payment_intent: "pi_test_intent",
      },
      "evt_paid_1",
    );

    await service.handleEvent(paid);
    expect(repository.committedReservationOrders).toEqual([ORDER_ID]);

    // A retried delivery of the SAME event is a duplicate and must not commit
    // the stock a second time.
    await service.handleEvent(paid);
    expect(repository.committedReservationOrders).toEqual([ORDER_ID]);
  });

  it("does not commit stock a second time for a redundant paid event", async () => {
    // The order is already PAID; a late payment_intent.succeeded is redundant.
    repository.seedOrder(orderSnapshot({ id: ORDER_ID, status: "PAID" }), [orderLine()]);
    repository.seedPayment(
      paymentSnapshot({
        orderId: ORDER_ID,
        stripePaymentIntentId: "pi_test_intent",
        stripeChargeId: "ch_test_charge",
      }),
    );

    const succeeded = event(
      "payment_intent.succeeded",
      {
        id: "pi_test_intent",
        object: "payment_intent",
        metadata: { orderId: ORDER_ID },
        latest_charge: "ch_test_charge",
      },
      "evt_paid_late",
    );

    await service.handleEvent(succeeded);
    expect(repository.committedReservationOrders).toEqual([]);
  });

  it("releases the held stock when the payment fails", async () => {
    seedAwaitingOrder();

    const failed = event(
      "payment_intent.payment_failed",
      {
        id: "pi_test_intent",
        object: "payment_intent",
        metadata: { orderId: ORDER_ID },
        last_payment_error: { code: "card_declined", message: "Your card was declined." },
      },
      "evt_failed_1",
    );

    await service.handleEvent(failed);

    expect(repository.releasedReservationOrders).toEqual([ORDER_ID]);
    expect(repository.committedReservationOrders).toEqual([]);
  });

  it("releases the held stock when the payment intent is cancelled", async () => {
    seedAwaitingOrder();

    const cancelled = event(
      "payment_intent.canceled",
      {
        id: "pi_test_intent",
        object: "payment_intent",
        metadata: { orderId: ORDER_ID },
        cancellation_reason: "abandoned",
      },
      "evt_cancelled_1",
    );

    await service.handleEvent(cancelled);

    expect(repository.releasedReservationOrders).toEqual([ORDER_ID]);
  });
});
