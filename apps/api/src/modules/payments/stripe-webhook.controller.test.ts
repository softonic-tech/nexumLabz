import "reflect-metadata";
import { BadRequestException } from "@nestjs/common";
import { createLogger } from "@nexum/observability";
import { buildForgedStripeEvent, buildSignedStripeEvent } from "@nexum/testing";
import { beforeEach, describe, expect, it } from "vitest";

import { TransitionTableOrderState } from "./order-state.port";
import { StripeWebhookController } from "./stripe-webhook.controller";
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
let controller: StripeWebhookController;

const PAID_INTENT = {
  id: "pi_test_intent",
  object: "payment_intent",
  metadata: { orderId: ORDER_ID },
  latest_charge: "ch_test_charge",
};

beforeEach(() => {
  repository = new FakePaymentsRepository();
  gateway = new FakeStripeGateway(SECRET);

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

  const logger = createLogger({ level: "silent", nodeEnv: "test", serviceName: "api" });

  controller = new StripeWebhookController(
    new StripeWebhookService(repository, new TransitionTableOrderState(), logger),
    gateway,
    logger,
  );
});

/** Narrow a Nest exception body without asserting its shape. */
function errorCode(error: unknown): string | null {
  if (!(error instanceof BadRequestException)) {
    return null;
  }

  const response: string | object = error.getResponse();

  if (typeof response === "object" && response !== null && "code" in response) {
    const code: unknown = Reflect.get(response, "code");
    return typeof code === "string" ? code : null;
  }

  return null;
}

describe("StripeWebhookController — signature verification", () => {
  it("accepts and applies a genuinely signed event", async () => {
    const signed = buildSignedStripeEvent({
      type: "payment_intent.succeeded",
      data: PAID_INTENT,
      secret: SECRET,
    });

    const result = await controller.handle(
      { rawBody: Buffer.from(signed.payload) },
      signed.signature,
    );

    expect(result.received).toBe(true);
    expect(result.outcome).toBe("applied");
    expect(repository.orders.get(ORDER_ID)?.status).toBe("PAID");
  });

  it("REJECTS an event signed with the wrong secret and changes nothing", async () => {
    // The security boundary of the whole endpoint. Without verification anyone
    // on the internet could POST payment_intent.succeeded and mark any order
    // paid — the webhook has no session to authenticate against.
    const forged = buildForgedStripeEvent({
      type: "payment_intent.succeeded",
      data: PAID_INTENT,
    });

    await expect(
      controller.handle({ rawBody: Buffer.from(forged.payload) }, forged.signature),
    ).rejects.toThrow(BadRequestException);

    expect(repository.orders.get(ORDER_ID)?.status).toBe("AWAITING_PAYMENT");
    expect(repository.processedEvents.size).toBe(0);
  });

  it("returns a generic reason for a bad signature", async () => {
    const forged = buildForgedStripeEvent({
      type: "payment_intent.succeeded",
      data: PAID_INTENT,
    });

    try {
      await controller.handle(
        { rawBody: Buffer.from(forged.payload) },
        forged.signature,
      );
      expect.unreachable("should have rejected the forged signature");
    } catch (error) {
      // An attacker probing signatures learns nothing from the response body.
      expect(errorCode(error)).toBe("INVALID_SIGNATURE");
    }
  });

  it("rejects a payload tampered with after signing", async () => {
    const signed = buildSignedStripeEvent({
      type: "payment_intent.succeeded",
      data: PAID_INTENT,
      secret: SECRET,
    });

    const tampered = signed.payload.replace("pi_test_intent", "pi_attacker_intent");

    await expect(
      controller.handle({ rawBody: Buffer.from(tampered) }, signed.signature),
    ).rejects.toThrow(BadRequestException);

    expect(repository.orders.get(ORDER_ID)?.status).toBe("AWAITING_PAYMENT");
  });

  it("rejects a replayed event outside Stripe's tolerance window", async () => {
    const stale = buildSignedStripeEvent({
      type: "payment_intent.succeeded",
      data: PAID_INTENT,
      secret: SECRET,
      timestamp: Math.floor(Date.now() / 1000) - 86_400,
    });

    await expect(
      controller.handle({ rawBody: Buffer.from(stale.payload) }, stale.signature),
    ).rejects.toThrow(BadRequestException);
  });

  it("rejects a request with no signature header", async () => {
    const signed = buildSignedStripeEvent({
      type: "payment_intent.succeeded",
      data: PAID_INTENT,
      secret: SECRET,
    });

    try {
      await controller.handle({ rawBody: Buffer.from(signed.payload) }, undefined);
      expect.unreachable("should have rejected the unsigned request");
    } catch (error) {
      expect(errorCode(error)).toBe("MISSING_SIGNATURE");
    }
  });

  it("reports a distinct error when the raw body is unavailable", async () => {
    // This failure means `rawBody: true` was lost from the bootstrap. It
    // presents as "every webhook 400s", and reporting it as a signature error
    // would send the next person debugging entirely the wrong way.
    const signed = buildSignedStripeEvent({
      type: "payment_intent.succeeded",
      data: PAID_INTENT,
      secret: SECRET,
    });

    try {
      await controller.handle({}, signed.signature);
      expect.unreachable("should have rejected the request with no raw body");
    } catch (error) {
      expect(errorCode(error)).toBe("RAW_BODY_UNAVAILABLE");
    }
  });

  it("verifies against the RAW bytes, not a re-serialised body", async () => {
    // Re-serialising changes key order and whitespace, so the HMAC no longer
    // matches. This is the single most common Stripe integration defect, and
    // this test is what stops a well-meaning body-parser change reintroducing it.
    const signed = buildSignedStripeEvent({
      type: "payment_intent.succeeded",
      data: PAID_INTENT,
      secret: SECRET,
    });

    const parsed: unknown = JSON.parse(signed.payload);
    const reSerialised = JSON.stringify(parsed, Object.keys(PAID_INTENT).sort());

    await expect(
      controller.handle({ rawBody: Buffer.from(reSerialised) }, signed.signature),
    ).rejects.toThrow(BadRequestException);
  });

  it("acknowledges a duplicate delivery with 200 rather than an error", async () => {
    const signed = buildSignedStripeEvent({
      type: "payment_intent.succeeded",
      data: PAID_INTENT,
      secret: SECRET,
      id: "evt_duplicate",
    });

    const first = await controller.handle(
      { rawBody: Buffer.from(signed.payload) },
      signed.signature,
    );
    const second = await controller.handle(
      { rawBody: Buffer.from(signed.payload) },
      signed.signature,
    );

    expect(first.outcome).toBe("applied");
    // A non-2xx would make Stripe retry an event we have already handled.
    expect(second.outcome).toBe("duplicate");
  });
});
