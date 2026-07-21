import "reflect-metadata";
import { toMinor } from "@nexum/contracts";
import { createLogger } from "@nexum/observability";
import { buildSignedStripeEvent } from "@nexum/testing";
import type Stripe from "stripe";
import { beforeEach, describe, expect, it } from "vitest";

import { IllegalOrderTransitionError, TransitionTableOrderState } from "./order-state.port";
import { StripeWebhookService } from "./stripe-webhook.service";
import {
  FakePaymentsRepository,
  FakeStripeGateway,
  orderLine,
  orderSnapshot,
  paymentSnapshot,
} from "./testing/payments.fakes";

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

/**
 * Build a genuinely signed event and parse it through the real SDK, so every
 * test here exercises the same construction path production does.
 */
function event(
  type: string,
  data: Readonly<Record<string, unknown>>,
  id?: string,
): Stripe.Event {
  const signed = buildSignedStripeEvent({
    type,
    data,
    secret: SECRET,
    ...(id === undefined ? {} : { id }),
  });

  return gateway.constructWebhookEvent(signed.payload, signed.signature);
}

function paymentIntent(overrides: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    id: "pi_test_intent",
    object: "payment_intent",
    metadata: { orderId: ORDER_ID },
    latest_charge: "ch_test_charge",
    ...overrides,
  };
}

function checkoutSession(
  overrides: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id: "cs_test_session",
    object: "checkout.session",
    metadata: { orderId: ORDER_ID },
    payment_status: "paid",
    payment_intent: "pi_test_intent",
    ...overrides,
  };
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

describe("idempotency", () => {
  it("applies an event once and reports a replay as a duplicate", async () => {
    seedAwaitingOrder();
    const succeeded = event("payment_intent.succeeded", paymentIntent(), "evt_fixed");

    const first = await service.handleEvent(succeeded);
    const second = await service.handleEvent(succeeded);

    expect(first.status).toBe("applied");
    expect(second.status).toBe("duplicate");

    // The real proof: the replay produced no second set of emails. Stripe
    // retries aggressively, and this is what stops three order confirmations.
    const confirmations = repository.outbox.filter(
      (entry) => entry.payload["templateKey"] === "order-confirmation",
    );
    expect(confirmations).toHaveLength(1);
  });

  it("rolls the event record back when the handler throws, so a retry can work", async () => {
    // A settlement event for an order that has already been DELIVERED is a
    // genuinely illegal transition (DELIVERED only leads to the refund states).
    // The whole transaction must roll back INCLUDING the dedupe row — otherwise
    // the event is permanently marked processed while having done nothing, and
    // Stripe's retry would be swallowed as a duplicate.
    repository.seedOrder(
      orderSnapshot({ id: ORDER_ID, status: "DELIVERED" }),
      [orderLine()],
    );
    repository.seedPayment(
      paymentSnapshot({ orderId: ORDER_ID, stripePaymentIntentId: "pi_test_intent" }),
    );

    const succeeded = event("payment_intent.succeeded", paymentIntent(), "evt_late");

    await expect(service.handleEvent(succeeded)).rejects.toThrow(
      IllegalOrderTransitionError,
    );

    expect(repository.processedEvents.has("evt_late")).toBe(false);
    expect(repository.orders.get(ORDER_ID)?.status).toBe("DELIVERED");
    // Nothing was half-applied on the way to the throw.
    expect(repository.outbox).toHaveLength(0);
  });
});

describe("stale cancellation", () => {
  it("never cancels a settled order on a payment_intent.canceled event", async () => {
    // An order can have several payment attempts. A cancellation of the
    // abandoned first attempt says nothing about the second one that paid.
    // Note PAID -> CANCELLED IS a legal transition (an operator may cancel a
    // paid order), so deferring to the transition table alone would wrongly
    // cancel this order. The cause, not just the transition, has to be checked.
    repository.seedOrder(orderSnapshot({ id: ORDER_ID, status: "PAID" }), [orderLine()]);
    repository.seedPayment(
      paymentSnapshot({ orderId: ORDER_ID, stripePaymentIntentId: "pi_test_intent" }),
    );

    const outcome = await service.handleEvent(
      event("payment_intent.canceled", paymentIntent({ cancellation_reason: "abandoned" })),
    );

    expect(outcome.status).toBe("applied");
    expect(repository.orders.get(ORDER_ID)?.status).toBe("PAID");
    expect(
      repository.orderEvents.some((entry) => entry.type === "payment.canceled.ignored"),
    ).toBe(true);
  });

  it("does cancel an order that never settled", async () => {
    repository.seedOrder(
      orderSnapshot({ id: ORDER_ID, status: "AWAITING_PAYMENT" }),
      [orderLine()],
    );
    repository.seedPayment(
      paymentSnapshot({
        orderId: ORDER_ID,
        status: "PROCESSING",
        stripePaymentIntentId: "pi_test_intent",
      }),
    );

    await service.handleEvent(
      event("payment_intent.canceled", paymentIntent({ cancellation_reason: "abandoned" })),
    );

    expect(repository.orders.get(ORDER_ID)?.status).toBe("CANCELLED");
  });
});

describe("payment settlement", () => {
  it("marks the order paid and queues the follow-up work", async () => {
    seedAwaitingOrder();

    const outcome = await service.handleEvent(
      event("payment_intent.succeeded", paymentIntent()),
    );

    expect(outcome.status).toBe("applied");
    expect(repository.orders.get(ORDER_ID)?.status).toBe("PAID");

    const topics = repository.outbox.map((entry) => entry.topic);
    expect(topics).toContain("email");
    // Gap-free invoice numbers are allocated at PAID only.
    expect(topics).toContain("invoice-pdf");
    expect(topics).toContain("order-fulfilment");
  });

  it("does NOT treat a completed-but-unpaid checkout as payment", async () => {
    // Asynchronous methods complete the session with payment_status "unpaid"
    // and settle later. Treating completion as payment is how an unpaid order
    // gets picked and shipped.
    seedAwaitingOrder();

    await service.handleEvent(
      event("checkout.session.completed", checkoutSession({ payment_status: "unpaid" })),
    );

    expect(repository.orders.get(ORDER_ID)?.status).toBe("AWAITING_PAYMENT");
    expect(
      repository.outbox.filter((entry) => entry.topic === "email"),
    ).toHaveLength(0);
  });

  it("settles a delayed payment when async_payment_succeeded arrives", async () => {
    seedAwaitingOrder();

    await service.handleEvent(
      event(
        "checkout.session.async_payment_succeeded",
        checkoutSession({ payment_status: "paid" }),
      ),
    );

    expect(repository.orders.get(ORDER_ID)?.status).toBe("PAID");
  });

  it("tolerates out-of-order duplicates that both want PAID", async () => {
    // checkout.session.completed and payment_intent.succeeded describe the same
    // settlement but carry DIFFERENT event ids, so the dedupe table cannot
    // collapse them. The second must be a no-op, not a PAID -> PAID throw.
    seedAwaitingOrder();

    await service.handleEvent(
      event("checkout.session.completed", checkoutSession(), "evt_a"),
    );
    const second = await service.handleEvent(
      event("payment_intent.succeeded", paymentIntent(), "evt_b"),
    );

    expect(second.status).toBe("applied");
    expect(repository.orders.get(ORDER_ID)?.status).toBe("PAID");

    const confirmations = repository.outbox.filter(
      (entry) => entry.payload["templateKey"] === "order-confirmation",
    );
    expect(confirmations).toHaveLength(1);
  });

  it("records a failure and queues the payment-failed email", async () => {
    seedAwaitingOrder();

    await service.handleEvent(
      event(
        "payment_intent.payment_failed",
        paymentIntent({
          last_payment_error: { code: "card_declined", message: "Your card was declined" },
        }),
      ),
    );

    expect(repository.orders.get(ORDER_ID)?.status).toBe("FAILED");
    expect(
      repository.outbox.some(
        (entry) => entry.payload["templateKey"] === "payment-failed",
      ),
    ).toBe(true);
  });

  it("ignores a stale failure for an order that already paid", async () => {
    repository.seedOrder(orderSnapshot({ id: ORDER_ID, status: "PAID" }), [orderLine()]);
    repository.seedPayment(
      paymentSnapshot({ orderId: ORDER_ID, stripePaymentIntentId: "pi_test_intent" }),
    );

    const outcome = await service.handleEvent(
      event("payment_intent.payment_failed", paymentIntent()),
    );

    expect(outcome.status).toBe("applied");
    expect(repository.orders.get(ORDER_ID)?.status).toBe("PAID");
  });
});

describe("strong customer authentication", () => {
  it("acknowledges a requires_action intent without settling the order", async () => {
    seedAwaitingOrder();

    const outcome = await service.handleEvent(
      event("payment_intent.requires_action", paymentIntent()),
    );

    expect(outcome.status).toBe("applied");

    // The order is NOT paid: SCA is still outstanding, so the polled status
    // endpoint keeps reporting AWAITING_PAYMENT / isPaid:false — the correct
    // "processing" state for the browser returning from Stripe.
    expect(repository.orders.get(ORDER_ID)?.status).toBe("AWAITING_PAYMENT");

    // The payment row reflects the authentication round trip...
    const payment = repository.payments.find(
      (entry) => entry.stripePaymentIntentId === "pi_test_intent",
    );
    expect(payment?.status).toBe("REQUIRES_ACTION");

    // ...and the timeline records it, so the state is acknowledged rather than
    // silently dropped as it was before.
    expect(
      repository.orderEvents.some((entry) => entry.type === "payment.requires_action"),
    ).toBe(true);

    // No settlement side effects: no emails, no invoice, no fulfilment.
    expect(repository.outbox).toHaveLength(0);
  });

  it("does not crash when the intent cannot be matched to an order", async () => {
    const outcome = await service.handleEvent(
      event("payment_intent.requires_action", paymentIntent({ metadata: {} })),
    );

    expect(outcome.status).toBe("applied");
    expect(repository.orderEvents).toHaveLength(0);
  });
});

describe("refund reconciliation", () => {
  function charge(amountRefunded: number): Record<string, unknown> {
    return {
      id: "ch_test_charge",
      object: "charge",
      metadata: { orderId: ORDER_ID },
      payment_intent: "pi_test_intent",
      amount: 4999,
      amount_refunded: amountRefunded,
    };
  }

  beforeEach(() => {
    repository.seedOrder(
      orderSnapshot({ id: ORDER_ID, status: "PAID", grandTotal: toMinor(4999) }),
      [orderLine()],
    );
    repository.seedPayment(
      paymentSnapshot({
        orderId: ORDER_ID,
        stripePaymentIntentId: "pi_test_intent",
        stripeChargeId: "ch_test_charge",
      }),
    );
  });

  it("records a refund issued directly in the Stripe dashboard", async () => {
    await service.handleEvent(event("charge.refunded", charge(2000), "evt_r1"));

    expect(repository.orders.get(ORDER_ID)?.refundedTotal).toBe(2000);
    expect(repository.orders.get(ORDER_ID)?.status).toBe("PARTIALLY_REFUNDED");
    expect(repository.refunds).toHaveLength(1);
  });

  it("does not double-count a refund it already knows about", async () => {
    // Converging on Stripe's TOTAL rather than adding a delta blindly is what
    // makes this handler commutative under out-of-order delivery.
    await service.handleEvent(event("charge.refunded", charge(2000), "evt_r1"));
    await service.handleEvent(event("charge.refunded", charge(2000), "evt_r2"));

    expect(repository.orders.get(ORDER_ID)?.refundedTotal).toBe(2000);
    expect(repository.refunds).toHaveLength(1);
  });

  it("records only the increment when a second refund raises the total", async () => {
    await service.handleEvent(event("charge.refunded", charge(2000), "evt_r1"));
    await service.handleEvent(event("charge.refunded", charge(4999), "evt_r2"));

    expect(repository.orders.get(ORDER_ID)?.refundedTotal).toBe(4999);
    expect(repository.refunds[1]?.amount).toBe(2999);
    expect(repository.orders.get(ORDER_ID)?.status).toBe("REFUNDED");
  });
});

describe("disputes", () => {
  it("records a chargeback and raises a notification", async () => {
    repository.seedOrder(orderSnapshot({ id: ORDER_ID, status: "PAID" }), [orderLine()]);
    repository.seedPayment(
      paymentSnapshot({ orderId: ORDER_ID, stripeChargeId: "ch_test_charge" }),
    );

    await service.handleEvent(
      event("charge.dispute.created", {
        id: "dp_test_dispute",
        object: "dispute",
        charge: "ch_test_charge",
        amount: 4999,
        currency: "eur",
        reason: "fraudulent",
        status: "needs_response",
        evidence_details: { due_by: 1_800_000_000 },
      }),
    );

    expect(repository.disputes[0]?.stripeDisputeId).toBe("dp_test_dispute");
    expect(repository.disputes[0]?.evidenceDueBy).toBeInstanceOf(Date);
    expect(
      repository.outbox.some((entry) => entry.topic === "notifications"),
    ).toBe(true);
  });
});

describe("catalog drift", () => {
  it("queues a drift check and never imports a Stripe-side edit", async () => {
    // Our database is the source of truth. Applying an inbound catalog change
    // would create a feedback loop with the outbound sync.
    const outcome = await service.handleEvent(
      event("product.updated", { id: "prod_x", object: "product", metadata: {} }),
    );

    expect(outcome.status).toBe("applied");
    const drift = repository.outbox.find((entry) => entry.topic === "stripe-sync");
    expect(drift?.payload["action"]).toBe("drift-check");
  });
});

describe("unhandled and unmatched events", () => {
  it("ignores an event type it has no handler for", async () => {
    const outcome = await service.handleEvent(
      event("customer.created", { id: "cus_x", object: "customer", metadata: {} }),
    );

    // 200 + ignored, not an error: a non-2xx makes Stripe retry forever.
    expect(outcome.status).toBe("ignored");
  });

  it("does not crash when an event cannot be matched to an order", async () => {
    const outcome = await service.handleEvent(
      event("payment_intent.succeeded", paymentIntent({ metadata: {} })),
    );

    expect(outcome.status).toBe("applied");
    expect(repository.outbox).toHaveLength(0);
  });
});
