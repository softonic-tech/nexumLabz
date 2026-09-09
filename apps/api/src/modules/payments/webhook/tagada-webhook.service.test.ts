import "reflect-metadata";
import { createLogger } from "@nexum/observability";
import { beforeEach, describe, expect, it } from "vitest";

import { TransitionTableOrderState } from "../order-state.port";
import {
  FakePaymentsRepository,
  TEST_CHECKOUT_TOKEN,
  TEST_ORDER_ID,
  TEST_PAYMENT_ID,
  TEST_PROVIDER_ORDER_ID,
  orderLine,
  orderSnapshot,
  paymentSnapshot,
  paymentSucceededEvent,
} from "./tagada-webhook.fakes";
import {
  tagadaWebhookEnvelopeSchema,
  type TagadaWebhookEnvelope,
} from "./tagada-webhook.schemas";
import { TagadaWebhookService, verifySettlement } from "./tagada-webhook.service";

let repository: FakePaymentsRepository;
let service: TagadaWebhookService;

const logger = createLogger({ level: "silent", nodeEnv: "test", serviceName: "api" });

/** Build the envelope THROUGH the schema — the service only ever sees parsed input. */
function envelope(input: Record<string, unknown>): TagadaWebhookEnvelope {
  return tagadaWebhookEnvelopeSchema.parse(input);
}

beforeEach(() => {
  repository = new FakePaymentsRepository();
  repository.seedOrder(orderSnapshot(), [orderLine()]);
  repository.seedPayment(paymentSnapshot());

  service = new TagadaWebhookService(repository, new TransitionTableOrderState(), logger);
});

// ---------------------------------------------------------------------------
// The amount check. REQUIRED, not an edge case.
// ---------------------------------------------------------------------------

describe("amount verification", () => {
  it("settles when the reported amount and currency match our recomputed total", async () => {
    const outcome = await service.handleEvent(envelope(paymentSucceededEvent()));

    expect(outcome).toEqual({ status: "applied", type: "payment/succeeded" });
    expect(repository.order().status).toBe("PAID");
  });

  it("does NOT mark the order paid when the reported amount differs", async () => {
    const outcome = await service.handleEvent(
      envelope(paymentSucceededEvent({ amount: 1 })),
    );

    expect(outcome.status).toBe("applied");
    expect(repository.order().status).toBe("PAYMENT_MISMATCH");
    expect(repository.order().status).not.toBe("PAID");

    const event = repository.orderEvents.find((entry) => entry.type === "payment.mismatch");
    expect(event?.message).toContain("AMOUNT_DIFFERS");
    // Customer-visible: the buyer must be able to see why their order stalled.
    expect(event?.isInternal).toBe(false);
  });

  it("does NOT mark the order paid when the reported currency differs", async () => {
    await service.handleEvent(envelope(paymentSucceededEvent({ currency: "USD" })));

    expect(repository.order().status).toBe("PAYMENT_MISMATCH");
    expect(
      repository.orderEvents.find((entry) => entry.type === "payment.mismatch")?.message,
    ).toContain("CURRENCY_DIFFERS");
  });

  it("does NOT mark the order paid when the amount is ABSENT — absence is never agreement", async () => {
    const body = paymentSucceededEvent();
    delete body["amount"];

    await service.handleEvent(envelope(body));

    expect(repository.order().status).toBe("PAYMENT_MISMATCH");
    expect(
      repository.orderEvents.find((entry) => entry.type === "payment.mismatch")?.message,
    ).toContain("AMOUNT_ABSENT");
  });

  it("treats a missing currency as AMOUNT_ABSENT too", async () => {
    const body = paymentSucceededEvent();
    delete body["currency"];

    await service.handleEvent(envelope(body));

    expect(repository.order().status).toBe("PAYMENT_MISMATCH");
  });

  it("records the ledger row with the REPORTED amount, not ours", async () => {
    await service.handleEvent(envelope(paymentSucceededEvent({ amount: 1 })));

    const recorded = repository.payments.find(
      (entry) => entry.providerPaymentId === TEST_PAYMENT_ID,
    );

    // The ledger must show what Tagada says AND what we say. Ours is on the order.
    expect(recorded?.amount).toBe(1);
    expect(repository.order().grandTotal).toBe(4999);
  });

  it("alerts an operator on every mismatch", async () => {
    await service.handleEvent(envelope(paymentSucceededEvent({ amount: 1 })));

    const alerts = repository.outboxFor("notifications");

    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.payload).toMatchObject({
      kind: "payment-mismatch",
      reason: "AMOUNT_DIFFERS",
      reportedAmount: 1,
      expectedAmount: 4999,
      expectedCurrency: "EUR",
    });
  });

  it("does not promote an order already in PAYMENT_MISMATCH, even on a second SUCCEEDED", async () => {
    await service.handleEvent(envelope(paymentSucceededEvent({ amount: 1 })));
    expect(repository.order().status).toBe("PAYMENT_MISMATCH");

    // A different event id, so the dedupe table does not collapse it. The state machine
    // is what has to hold here.
    await service.handleEvent(
      envelope(paymentSucceededEvent({ id: "evt_tgd_0002", amount: 4999 })),
    );

    expect(repository.order().status).toBe("PAYMENT_MISMATCH");
    expect(repository.committedReservationOrders).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// PAYMENT_MISMATCH is an OPERATOR-ONLY hold. No automated handler may leave it.
// ---------------------------------------------------------------------------

describe("PAYMENT_MISMATCH is operator-only", () => {
  /** Park the order on operator hold the way production does: a wrong-amount settlement. */
  async function park(): Promise<void> {
    await service.handleEvent(envelope(paymentSucceededEvent({ amount: 1 })));
    expect(repository.order().status).toBe("PAYMENT_MISMATCH");
  }

  it("does not let a later FAILURE event release the stock the hold is keeping reserved", async () => {
    // The gap that was live: `ORDER_STATUS_TRANSITIONS` legalises
    // PAYMENT_MISMATCH -> FAILED and `isRedundantTransition` blocked only the PAID edge, so
    // an ordinary vendor retry passed both gates, set the order FAILED and called
    // `releaseReservationsForOrder`. That is the exact inverse of `applyMismatch`'s
    // documented invariant: money may have moved, so the stock stays held. Releasing it
    // hands the same units back to the shelf while a possibly-paid order is still open.
    await park();

    const outcome = await service.handleEvent(
      envelope(paymentSucceededEvent({ id: "evt_late_fail", type: "payment/failed" })),
    );

    // ACKed and deduped — the event really was delivered — but nothing moved.
    expect(outcome.status).toBe("applied");
    expect(repository.order().status).toBe("PAYMENT_MISMATCH");
    expect(repository.releasedReservationOrders).toHaveLength(0);
    expect(repository.committedReservationOrders).toHaveLength(0);
    // No "payment failed" email for an order the provider may well have charged.
    expect(repository.emailTemplates()).toHaveLength(0);
  });

  it("blocks payment/rejected and order/failed the same way", async () => {
    await park();

    for (const [id, type] of [
      ["evt_rej", "payment/rejected"],
      ["evt_ord_fail", "order/failed"],
    ] as const) {
      await service.handleEvent(envelope(paymentSucceededEvent({ id, type })));
    }

    expect(repository.order().status).toBe("PAYMENT_MISMATCH");
    expect(repository.releasedReservationOrders).toHaveLength(0);
  });

  it("does not let a REFUND event walk the order out of the hold", async () => {
    await park();

    const outcome = await service.handleEvent(
      envelope({
        id: "evt_refund_on_hold",
        type: "payment/refunded",
        checkoutToken: TEST_CHECKOUT_TOKEN,
        paymentId: TEST_PAYMENT_ID,
        refundedAmount: 4999,
        occurredAt: new Date().toISOString(),
      }),
    );

    expect(outcome.status).toBe("applied");
    expect(repository.order().status).toBe("PAYMENT_MISMATCH");
    expect(repository.order().status).not.toBe("REFUNDED");
    // Nothing converged: reconciling a held order is the operator's decision, and the next
    // refund event reports Tagada's CUMULATIVE total, so nothing is lost by waiting.
    expect(repository.order().refundedTotal).toBe(0);
    expect(repository.refunds).toHaveLength(0);
  });

  it("still ACKs and dedupes, so TagadaPay does not retry-storm a held order", async () => {
    await park();

    const body = paymentSucceededEvent({ id: "evt_late_fail", type: "payment/failed" });

    expect((await service.handleEvent(envelope(body))).status).toBe("applied");
    expect((await service.handleEvent(envelope(body))).status).toBe("duplicate");
    expect(repository.order().status).toBe("PAYMENT_MISMATCH");
  });
});

describe("verifySettlement (pure)", () => {
  const order = orderSnapshot();

  it("is case-insensitive on the currency code", () => {
    expect(
      verifySettlement(envelope(paymentSucceededEvent({ currency: "eur" })), order).settle,
    ).toBe(true);
  });

  it("refuses a currency that is not a valid ISO-4217 code at all", () => {
    const verdict = verifySettlement(
      envelope(paymentSucceededEvent({ currency: "€€€" })),
      order,
    );

    expect(verdict).toEqual({ settle: false, reason: "CURRENCY_DIFFERS" });
  });
});

// ---------------------------------------------------------------------------
// The happy path
// ---------------------------------------------------------------------------

describe("settlement", () => {
  it("commits reservations and enqueues only the job families that have consumers", async () => {
    await service.handleEvent(envelope(paymentSucceededEvent()));

    expect(repository.order().status).toBe("PAID");
    expect(repository.committedReservationOrders).toEqual([TEST_ORDER_ID]);
    expect(repository.releasedReservationOrders).toHaveLength(0);

    expect(repository.emailTemplates()).toEqual([
      "order-confirmation",
      "payment-receipt",
      "admin-new-order",
    ]);
    // NOT ENQUEUED, and this assertion is inverted on purpose. `invoices` and
    // `fulfilment` are empty modules, so these topics have no handler and the
    // dispatcher dead-letters them: every settled order used to leave two rows
    // burning ~8 retries each. The producers come back in the same change as
    // their consumers — see order-settlement.ts.
    expect(repository.outboxFor("invoice-pdf")).toHaveLength(0);
    expect(repository.outboxFor("order-fulfilment")).toHaveLength(0);
  });

  it("stamps the settlement with the time the EVENT reports, not the time we processed it", async () => {
    const occurredAt = new Date(Date.now() - 120_000).toISOString();

    await service.handleEvent(envelope(paymentSucceededEvent({ occurredAt })));

    expect(repository.paidAt.get(TEST_ORDER_ID)?.toISOString()).toBe(occurredAt);
  });

  it("accepts order/paid as an equivalent settlement trigger", async () => {
    const outcome = await service.handleEvent(
      envelope(paymentSucceededEvent({ id: "evt_order_paid", type: "order/paid" })),
    );

    expect(outcome.status).toBe("applied");
    expect(repository.order().status).toBe("PAID");
  });

  it("treats a second settlement event for an already PAID order as a no-op", async () => {
    await service.handleEvent(envelope(paymentSucceededEvent()));
    await service.handleEvent(
      envelope(paymentSucceededEvent({ id: "evt_order_paid", type: "order/paid" })),
    );

    expect(repository.order().status).toBe("PAID");
    // Committed exactly once — a double decrement is a phantom stock loss.
    expect(repository.committedReservationOrders).toEqual([TEST_ORDER_ID]);
  });

  it("does NOT throw (or 500) when a second settlement for a PAID order carries no amount", async () => {
    await service.handleEvent(envelope(paymentSucceededEvent()));
    expect(repository.order().status).toBe("PAID");

    // `order/paid` after `payment/succeeded` is routine, and it can arrive with no amount.
    // Absence would send a still-open order to PAYMENT_MISMATCH — but this order is already
    // resolved, so the late event must be an idempotent no-op, NOT an illegal
    // PAID -> PAYMENT_MISMATCH transition that throws out of the handler and 500s the
    // webhook (which would make TagadaPay retry the same 500 forever).
    const secondBody = paymentSucceededEvent({ id: "evt_order_paid", type: "order/paid" });
    delete secondBody["amount"];

    const outcome = await service.handleEvent(envelope(secondBody));

    expect(outcome.status).toBe("applied");
    expect(repository.order().status).toBe("PAID");
    // It never touched the mismatch machinery: no alert, no mismatch order event.
    expect(repository.outboxFor("notifications")).toHaveLength(0);
    expect(
      repository.orderEvents.find((entry) => entry.type === "payment.mismatch"),
    ).toBeUndefined();
  });

  it("does NOT throw (or 500) when a settlement arrives after the order is FULFILLING", async () => {
    // `applyPaid` enqueues the fulfilment job in the SAME transaction that marks the order
    // PAID, so the order can legitimately be FULFILLING (or beyond) by the time TagadaPay's
    // SECOND settlement event id — `payment/succeeded` then `order/paid`, each distinct and
    // uncollapsible by the dedupe table — lands. FULFILLING has no edge back to PAID, so
    // without the redundancy guard `assertTransition("FULFILLING", "PAID")` throws, the
    // webhook 500s, and the rolled-back provider_event row makes TagadaPay replay the same
    // 500 forever. The late event must be an idempotent no-op instead.
    repository.seedOrder(orderSnapshot({ status: "FULFILLING" }), [orderLine()]);

    const outcome = await service.handleEvent(
      envelope(paymentSucceededEvent({ id: "evt_order_paid", type: "order/paid" })),
    );

    expect(outcome.status).toBe("applied");
    expect(repository.order().status).toBe("FULFILLING");
    // No second commit: the sale was already booked when the order first reached PAID.
    expect(repository.committedReservationOrders).toHaveLength(0);
    expect(repository.outboxFor("notifications")).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Dedupe
// ---------------------------------------------------------------------------

describe("dedupe", () => {
  it("runs the handler once and reports duplicate for a repeated event id", async () => {
    const body = paymentSucceededEvent();

    const first = await service.handleEvent(envelope(body));
    const second = await service.handleEvent(envelope(body));

    expect(first.status).toBe("applied");
    expect(second).toEqual({ status: "duplicate", type: "payment/succeeded" });
    expect(repository.handlerRuns).toBe(1);
    expect(repository.providerEvents).toHaveLength(1);
  });

  it("records whether the dedupe key was vendor-supplied or derived", async () => {
    const body = paymentSucceededEvent();
    delete body["id"];

    await service.handleEvent(envelope(body));

    expect(repository.providerEvents[0]?.derived).toBe(true);
    expect(repository.providerEvents[0]?.type).toBe("payment/succeeded");
  });
});

// ---------------------------------------------------------------------------
// Correlation
// ---------------------------------------------------------------------------

describe("correlation", () => {
  it("resolves by checkoutToken", async () => {
    const body = paymentSucceededEvent();
    delete body["orderId"];

    const outcome = await service.handleEvent(envelope(body));

    expect(outcome.status).toBe("applied");
    expect(repository.order().status).toBe("PAID");
  });

  it("resolves by cartToken when checkoutToken is absent", async () => {
    const body = paymentSucceededEvent({ cartToken: TEST_ORDER_ID });
    delete body["checkoutToken"];
    delete body["orderId"];

    const outcome = await service.handleEvent(envelope(body));

    expect(outcome.status).toBe("applied");
    expect(repository.order().status).toBe("PAID");
  });

  it("resolves by providerOrderId when both tokens are absent", async () => {
    repository.seedOrder(
      orderSnapshot({ providerOrderId: TEST_PROVIDER_ORDER_ID }),
      [orderLine()],
    );

    const body = paymentSucceededEvent();
    delete body["checkoutToken"];

    const outcome = await service.handleEvent(envelope(body));

    expect(outcome.status).toBe("applied");
    expect(repository.order().status).toBe("PAID");
  });

  it("prefers checkoutToken over the other two", async () => {
    // A second order that would match by providerOrderId. Rank 1 must win.
    repository.seedOrder(
      orderSnapshot({
        id: "22222222-2222-4222-8222-222222222222",
        orderNumber: "NX-2026-000999",
        providerCheckoutToken: "chk_other",
        providerOrderId: TEST_PROVIDER_ORDER_ID,
      }),
    );

    await service.handleEvent(envelope(paymentSucceededEvent()));

    expect(repository.order(TEST_ORDER_ID).status).toBe("PAID");
    expect(repository.order("22222222-2222-4222-8222-222222222222").status).toBe(
      "AWAITING_PAYMENT",
    );
  });

  it("ACKs an uncorrelatable event as unmatched, changing nothing", async () => {
    const body = paymentSucceededEvent({ checkoutToken: "chk_someone_elses" });
    delete body["orderId"];

    const outcome = await service.handleEvent(envelope(body));

    expect(outcome).toEqual({ status: "unmatched", type: "payment/succeeded" });
    expect(repository.order().status).toBe("AWAITING_PAYMENT");
    // The correlation key matched no order, so the dedupe row must have ROLLED BACK
    // with the transaction. If it committed, the redelivery below would be swallowed.
    expect(repository.providerEvents).toHaveLength(0);
  });

  it("does NOT burn the dedupe key on a miss, so a later redelivery still applies", async () => {
    // A payment-scoped delivery that can only correlate by Tagada's own order id — which
    // has not been backfilled onto our order yet, so this arrives BEFORE we can match it.
    const body = paymentSucceededEvent();
    delete body["checkoutToken"];
    delete body["cartToken"];

    const first = await service.handleEvent(envelope(body));
    expect(first).toEqual({ status: "unmatched", type: "payment/succeeded" });
    // Rolled back: the event id is still free.
    expect(repository.providerEvents).toHaveLength(0);

    // The order becomes correlatable (an earlier event finally backfilled providerOrderId).
    repository.seedOrder(
      orderSnapshot({ providerOrderId: TEST_PROVIDER_ORDER_ID }),
      [orderLine()],
    );

    // The SAME event id, redelivered, now matches and settles the order — proof the first
    // miss did not permanently poison this event's dedupe key.
    const second = await service.handleEvent(envelope(body));
    expect(second.status).toBe("applied");
    expect(repository.order().status).toBe("PAID");
    expect(repository.providerEvents).toHaveLength(1);
  });

  it("ACKs an event carrying NONE of the three keys as unmatched, without a transaction", async () => {
    const body = paymentSucceededEvent();
    delete body["checkoutToken"];
    delete body["orderId"];

    const outcome = await service.handleEvent(envelope(body));

    expect(outcome).toEqual({ status: "unmatched", type: "payment/succeeded" });
    expect(repository.providerEvents).toHaveLength(0);
    expect(repository.handlerRuns).toBe(0);
  });

  it("ignores an event type it has no handler for", async () => {
    const outcome = await service.handleEvent(
      envelope(paymentSucceededEvent({ type: "checkout/initiated" })),
    );

    expect(outcome.status).toBe("ignored");
    expect(repository.order().status).toBe("AWAITING_PAYMENT");
  });
});

describe("providerOrderId backfill", () => {
  it("backfills on the first correlated event", async () => {
    await service.handleEvent(envelope(paymentSucceededEvent()));

    expect(repository.order().providerOrderId).toBe(TEST_PROVIDER_ORDER_ID);
    expect(repository.providerOrderLinks).toEqual([
      { orderId: TEST_ORDER_ID, providerOrderId: TEST_PROVIDER_ORDER_ID },
    ]);
  });

  it("does NOT overwrite it on a later event", async () => {
    await service.handleEvent(envelope(paymentSucceededEvent()));

    await service.handleEvent(
      envelope(
        paymentSucceededEvent({
          id: "evt_tgd_0002",
          type: "payment/refunded",
          orderId: "tgd_order_DIFFERENT",
          refundedAmount: 4999,
        }),
      ),
    );

    expect(repository.order().providerOrderId).toBe(TEST_PROVIDER_ORDER_ID);
    // Exactly one link attempt: the second event saw a non-null column and skipped it.
    expect(repository.providerOrderLinks).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Failure and refund handlers
// ---------------------------------------------------------------------------

describe("failure", () => {
  it("fails the order and RELEASES the held stock", async () => {
    const outcome = await service.handleEvent(
      envelope(
        paymentSucceededEvent({
          id: "evt_fail",
          type: "payment/failed",
          failureCode: "card_declined",
          failureMessage: "Insufficient funds",
        }),
      ),
    );

    expect(outcome.status).toBe("applied");
    expect(repository.order().status).toBe("FAILED");
    expect(repository.releasedReservationOrders).toEqual([TEST_ORDER_ID]);
    expect(repository.committedReservationOrders).toHaveLength(0);
    expect(repository.emailTemplates()).toEqual(["payment-failed"]);
  });

  it("treats payment/rejected the same way", async () => {
    await service.handleEvent(
      envelope(paymentSucceededEvent({ id: "evt_rej", type: "payment/rejected" })),
    );

    expect(repository.order().status).toBe("FAILED");
  });

  it("ignores a failure event arriving after the order is demonstrably paid", async () => {
    await service.handleEvent(envelope(paymentSucceededEvent()));

    await service.handleEvent(
      envelope(paymentSucceededEvent({ id: "evt_late_fail", type: "payment/failed" })),
    );

    expect(repository.order().status).toBe("PAID");
    expect(repository.releasedReservationOrders).toHaveLength(0);
  });

  it("does NOT corrupt the settlement ledger row when a late failure arrives after PAID", async () => {
    await service.handleEvent(envelope(paymentSucceededEvent()));

    const settled = repository.payments.find(
      (entry) => entry.providerPaymentId === TEST_PAYMENT_ID,
    );
    expect(settled?.status).toBe("SUCCEEDED");

    // A late, out-of-order payment/failed for the SAME payment id must leave the
    // settlement row untouched: the redundancy guard runs BEFORE any ledger write, so the
    // row is never flipped to FAILED behind an order that stays PAID. That disagreement is
    // exactly what moving the guard ahead of the write prevents.
    await service.handleEvent(
      envelope(paymentSucceededEvent({ id: "evt_late_fail", type: "payment/failed" })),
    );

    const after = repository.payments.find(
      (entry) => entry.providerPaymentId === TEST_PAYMENT_ID,
    );
    expect(after?.status).toBe("SUCCEEDED");
    expect(repository.order().status).toBe("PAID");
  });

  it("does NOT mutate a payment row belonging to a DIFFERENT order", async () => {
    // A second order, already settled, whose payment row carries its own provider id.
    const OTHER_ORDER_ID = "22222222-2222-4222-8222-222222222222";
    const OTHER_PAYMENT_ID = "tgd_pay_other";
    repository.seedOrder(
      orderSnapshot({
        id: OTHER_ORDER_ID,
        orderNumber: "NX-2026-000999",
        status: "PAID",
        providerCheckoutToken: "chk_other",
      }),
    );
    repository.seedPayment(
      paymentSnapshot({
        id: "payment-other",
        orderId: OTHER_ORDER_ID,
        status: "SUCCEEDED",
        providerPaymentId: OTHER_PAYMENT_ID,
      }),
    );

    // A failure that correlates to OUR order (by checkoutToken) but names the OTHER
    // order's payment id. The update is scoped to the correlated order, so the other
    // order's row must not move even though the provider id matches it.
    const body = paymentSucceededEvent({ type: "payment/failed", paymentId: OTHER_PAYMENT_ID });
    delete body["orderId"];

    await service.handleEvent(envelope(body));

    expect(repository.order().status).toBe("FAILED");
    expect(
      repository.payments.find((entry) => entry.providerPaymentId === OTHER_PAYMENT_ID)?.status,
    ).toBe("SUCCEEDED");
  });
});

describe("refund reconciliation", () => {
  beforeEach(async () => {
    await service.handleEvent(envelope(paymentSucceededEvent()));
  });

  it("converges by DIFFERENCE, so a redelivered total is a no-op", async () => {
    const refund = {
      id: "evt_refund_1",
      type: "payment/refunded",
      checkoutToken: TEST_CHECKOUT_TOKEN,
      paymentId: TEST_PAYMENT_ID,
      refundedAmount: 1000,
      occurredAt: new Date().toISOString(),
    };

    await service.handleEvent(envelope(refund));

    expect(repository.order().refundedTotal).toBe(1000);
    expect(repository.order().status).toBe("PARTIALLY_REFUNDED");
    expect(repository.refunds).toHaveLength(1);
    expect(repository.refunds[0]?.amount).toBe(1000);

    // Same total again under a new event id: nothing more is owed.
    await service.handleEvent(envelope({ ...refund, id: "evt_refund_2" }));

    expect(repository.order().refundedTotal).toBe(1000);
    expect(repository.refunds).toHaveLength(1);
  });

  it("moves to REFUNDED once the provider total reaches the grand total", async () => {
    await service.handleEvent(
      envelope({
        id: "evt_refund_full",
        type: "order/refunded",
        checkoutToken: TEST_CHECKOUT_TOKEN,
        refundedAmount: 4999,
        occurredAt: new Date().toISOString(),
      }),
    );

    expect(repository.order().status).toBe("REFUNDED");
    expect(repository.order().refundedTotal).toBe(4999);
  });

  it("does nothing when the event carries no refundedAmount", async () => {
    await service.handleEvent(
      envelope({
        id: "evt_refund_empty",
        type: "payment/refunded",
        checkoutToken: TEST_CHECKOUT_TOKEN,
        occurredAt: new Date().toISOString(),
      }),
    );

    expect(repository.order().refundedTotal).toBe(0);
    expect(repository.order().status).toBe("PAID");
  });
});
