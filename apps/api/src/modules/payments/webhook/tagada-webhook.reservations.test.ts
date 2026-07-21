import "reflect-metadata";
import { createLogger } from "@nexum/observability";
import { beforeEach, describe, expect, it } from "vitest";

import { TransitionTableOrderState } from "../order-state.port";
import {
  FakePaymentsRepository,
  TEST_ORDER_ID,
  orderLine,
  orderSnapshot,
  paymentSnapshot,
  paymentSucceededEvent,
} from "./tagada-webhook.fakes";
import {
  tagadaWebhookEnvelopeSchema,
  type TagadaWebhookEnvelope,
} from "./tagada-webhook.schemas";
import { TagadaWebhookService } from "./tagada-webhook.service";

/**
 * STOCK MOVEMENT, ISOLATED.
 *
 * Reservations are the one thing a webhook touches that cannot be reversed by an operator
 * with a database console: an over-decrement is a phantom out-of-stock, and an
 * over-release is an oversell. Each of the three settlement outcomes moves stock a
 * different way, and the PAYMENT_MISMATCH one is the counter-intuitive case that this
 * file exists to pin down.
 */

let repository: FakePaymentsRepository;
let service: TagadaWebhookService;

const logger = createLogger({ level: "silent", nodeEnv: "test", serviceName: "api" });

function envelope(input: Record<string, unknown>): TagadaWebhookEnvelope {
  return tagadaWebhookEnvelopeSchema.parse(input);
}

beforeEach(() => {
  repository = new FakePaymentsRepository();
  repository.seedOrder(orderSnapshot(), [orderLine()]);
  repository.seedPayment(paymentSnapshot());

  service = new TagadaWebhookService(repository, new TransitionTableOrderState(), logger);
});

describe("PAID — the sale is confirmed", () => {
  it("commits the reservations and never releases them", async () => {
    await service.handleEvent(envelope(paymentSucceededEvent()));

    expect(repository.committedReservationOrders).toEqual([TEST_ORDER_ID]);
    expect(repository.releasedReservationOrders).toHaveLength(0);
  });

  it("commits exactly once across a redelivery under a new event id", async () => {
    await service.handleEvent(envelope(paymentSucceededEvent()));
    await service.handleEvent(
      envelope(paymentSucceededEvent({ id: "evt_tgd_0002", type: "order/paid" })),
    );

    expect(repository.committedReservationOrders).toEqual([TEST_ORDER_ID]);
  });
});

describe("FAILED — the payment did not happen", () => {
  it("releases the reservations and never commits them", async () => {
    await service.handleEvent(
      envelope(paymentSucceededEvent({ id: "evt_fail", type: "payment/failed" })),
    );

    expect(repository.releasedReservationOrders).toEqual([TEST_ORDER_ID]);
    expect(repository.committedReservationOrders).toHaveLength(0);
  });
});

describe("PAYMENT_MISMATCH — stock stays held", () => {
  /**
   * THE NON-OBVIOUS HALF.
   *
   * The event says a payment SUCCEEDED, just not for the amount we asked for. Money may
   * very well have moved. Releasing the reservations would put those units back on the
   * shelf while a possibly-paid order is still open — an oversell. Committing them would
   * record a sale at a price we never agreed to. So we do NEITHER, and the stock stays
   * reserved until an operator resolves the order.
   */
  for (const [label, overrides] of [
    ["amount differs", { amount: 1 }],
    ["currency differs", { currency: "USD" }],
  ] as const) {
    it(`neither commits nor releases when the ${label}`, async () => {
      await service.handleEvent(envelope(paymentSucceededEvent(overrides)));

      expect(repository.order().status).toBe("PAYMENT_MISMATCH");
      expect(repository.committedReservationOrders).toHaveLength(0);
      expect(repository.releasedReservationOrders).toHaveLength(0);
    });
  }

  it("neither commits nor releases when the amount is absent", async () => {
    const body = paymentSucceededEvent();
    delete body["amount"];

    await service.handleEvent(envelope(body));

    expect(repository.order().status).toBe("PAYMENT_MISMATCH");
    expect(repository.committedReservationOrders).toHaveLength(0);
    expect(repository.releasedReservationOrders).toHaveLength(0);
  });

  it("enqueues NO customer-facing or invoice job on a mismatch", async () => {
    await service.handleEvent(envelope(paymentSucceededEvent({ amount: 1 })));

    // Nothing gap-free-numbered and nothing the customer receives may fire on an
    // unreconciled payment. Only the operator alert.
    expect(repository.outboxFor("email")).toHaveLength(0);
    expect(repository.outboxFor("invoice-pdf")).toHaveLength(0);
    expect(repository.outboxFor("order-fulfilment")).toHaveLength(0);
    expect(repository.outboxFor("notifications")).toHaveLength(1);
  });
});
