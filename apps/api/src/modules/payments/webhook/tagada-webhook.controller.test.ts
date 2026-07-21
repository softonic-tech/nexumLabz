import "reflect-metadata";
import { BadRequestException } from "@nestjs/common";
import { parseServerEnv, type ServerEnv } from "@nexum/config";
import { createLogger } from "@nexum/observability";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TransitionTableOrderState } from "../order-state.port";
import { signTagadaBody } from "./tagada-signature";
import { TagadaWebhookController, type RawBodyRequest } from "./tagada-webhook.controller";
import {
  FakePaymentsRepository,
  TEST_TAGADA_WEBHOOK_SECRET,
  buildForgedTagadaEvent,
  buildSignedTagadaEvent,
  orderLine,
  orderSnapshot,
  paymentSnapshot,
  paymentSucceededEvent,
} from "./tagada-webhook.fakes";
import { TagadaWebhookService } from "./tagada-webhook.service";

const TEST_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://nexum:nexum@localhost:5432/nexum",
  DIRECT_DATABASE_URL: "postgresql://nexum:nexum@localhost:5432/nexum",
  JWT_ACCESS_SECRET: "a".repeat(32),
  TAGADA_API_KEY: "sk_crm_test_abc123def456ghi789",
  TAGADA_STORE_ID: "store_test_1",
  TAGADA_WEBHOOK_SECRET: TEST_TAGADA_WEBHOOK_SECRET,
  TAGADA_CHECKOUT_URL: "https://checkout.tagadapay.test",
  EMAIL_TRANSPORT: "smtp",
  SMTP_URL: "smtp://localhost:1025",
  EMAIL_FROM: "no-reply@example.com",
  S3_ENDPOINT: "http://localhost:9000",
  S3_BUCKET: "nexum-media",
  S3_ACCESS_KEY_ID: "key",
  S3_SECRET_ACCESS_KEY: "secret",
  CORS_ALLOWED_ORIGINS: "http://localhost:3000",
  STOREFRONT_URL: "http://localhost:3000",
  DASHBOARD_URL: "http://localhost:3001",
  REVALIDATE_SIGNING_SECRET: "b".repeat(32),
};

let repository: FakePaymentsRepository;
let controller: TagadaWebhookController;

beforeEach(() => {
  repository = new FakePaymentsRepository();
  repository.seedOrder(orderSnapshot(), [orderLine()]);
  repository.seedPayment(paymentSnapshot());

  const logger = createLogger({ level: "silent", nodeEnv: "test", serviceName: "api" });
  const config: ServerEnv = parseServerEnv(TEST_ENV);

  controller = new TagadaWebhookController(
    new TagadaWebhookService(repository, new TransitionTableOrderState(), logger),
    config,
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

async function codeOf(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise;
    return null;
  } catch (error) {
    return errorCode(error);
  }
}

// ---------------------------------------------------------------------------
// Steps 1-4 — the security boundary
// ---------------------------------------------------------------------------

describe("TagadaWebhookController — signature verification", () => {
  it("accepts and applies a genuinely signed event", async () => {
    const signed = buildSignedTagadaEvent(paymentSucceededEvent());

    const result = await controller.handle({ rawBody: signed.rawBody }, signed.signature);

    expect(result).toEqual({ received: true, outcome: "applied" });
    expect(repository.order().status).toBe("PAID");
  });

  it("rejects a MISSING raw body with a code distinct from a signature failure", async () => {
    // This exact failure means `rawBody: true` was lost from the bootstrap. It presents
    // as "every webhook 400s", and a generic signature error would send whoever debugs
    // it next in precisely the wrong direction.
    const signed = buildSignedTagadaEvent(paymentSucceededEvent());
    const empty: RawBodyRequest = {};

    expect(await codeOf(controller.handle(empty, signed.signature))).toBe(
      "RAW_BODY_UNAVAILABLE",
    );
    expect(repository.order().status).toBe("AWAITING_PAYMENT");
  });

  it("rejects a missing signature header", async () => {
    const signed = buildSignedTagadaEvent(paymentSucceededEvent());

    expect(await codeOf(controller.handle({ rawBody: signed.rawBody }, undefined))).toBe(
      "MISSING_SIGNATURE",
    );
    expect(await codeOf(controller.handle({ rawBody: signed.rawBody }, ""))).toBe(
      "MISSING_SIGNATURE",
    );
  });

  it("rejects a forged signature and changes nothing", async () => {
    const forged = buildForgedTagadaEvent(paymentSucceededEvent());

    expect(await codeOf(controller.handle({ rawBody: forged.rawBody }, forged.signature))).toBe(
      "INVALID_SIGNATURE",
    );
    expect(repository.order().status).toBe("AWAITING_PAYMENT");
    expect(repository.providerEvents).toHaveLength(0);
  });

  it("rejects a body tampered with after signing", async () => {
    const signed = buildSignedTagadaEvent(paymentSucceededEvent({ amount: 4999 }));
    const tampered = Buffer.from(signed.payload.replace("4999", "1"), "utf8");

    expect(await codeOf(controller.handle({ rawBody: tampered }, signed.signature))).toBe(
      "INVALID_SIGNATURE",
    );
    expect(repository.order().status).toBe("AWAITING_PAYMENT");
  });

  it("rejects a header without the sha256= scheme", async () => {
    const signed = buildSignedTagadaEvent(paymentSucceededEvent());
    const bare = signed.signature.slice("sha256=".length);

    expect(await codeOf(controller.handle({ rawBody: signed.rawBody }, bare))).toBe(
      "INVALID_SIGNATURE",
    );
  });

  it("PROVES the route needs the RAW body: a JSON-reparsed body fails verification", async () => {
    // The whole reason `main.ts` bootstraps with `{ rawBody: true }`. If the controller
    // ever saw a re-serialised body instead of the transmitted bytes, this is what would
    // happen to every single real delivery — and only this test would have caught it.
    const signed = buildSignedTagadaEvent(paymentSucceededEvent());

    const reparsed: unknown = JSON.parse(signed.rawBody.toString("utf8"));
    const reserialised = Buffer.from(JSON.stringify(reparsed, null, 2), "utf8");

    expect(reserialised.equals(signed.rawBody)).toBe(false);
    expect(await codeOf(controller.handle({ rawBody: reserialised }, signed.signature))).toBe(
      "INVALID_SIGNATURE",
    );
  });
});

// ---------------------------------------------------------------------------
// Step 5 — JSON
// ---------------------------------------------------------------------------

describe("TagadaWebhookController — malformed bodies", () => {
  it("rejects a correctly signed body that is not JSON", async () => {
    const rawBody = Buffer.from("this is not json", "utf8");
    // Signed over THESE bytes, so the failure is unambiguously the JSON step and not the
    // HMAC. A valid signature over garbage is exactly what a broken sender produces.
    const signature = signTagadaBody(rawBody, TEST_TAGADA_WEBHOOK_SECRET);

    expect(await codeOf(controller.handle({ rawBody }, signature))).toBe("MALFORMED_BODY");
    expect(repository.order().status).toBe("AWAITING_PAYMENT");
  });

  it("rejects a signed body that is valid JSON but not an object", async () => {
    const rawBody = Buffer.from('"just a string"', "utf8");
    const signature = signTagadaBody(rawBody, TEST_TAGADA_WEBHOOK_SECRET);

    // Flattening a non-object yields `{}`, which fails the schema — so this is the
    // unparsable path, not a 400.
    const result = await controller.handle({ rawBody }, signature);

    expect(result.outcome).toBe("unparsable");
  });
});

// ---------------------------------------------------------------------------
// Step 6 — schema. NEVER a 400.
// ---------------------------------------------------------------------------

describe("TagadaWebhookController — verified but unparsable", () => {
  it("answers 200 { unparsable } and alerts, rather than 400", async () => {
    // A 4xx would make TagadaPay retry a payload we will keep failing on: a retry storm
    // on top of an outage. One loud alert and an order visibly stuck is the right shape.
    const signed = buildSignedTagadaEvent({ noTypeField: true, amount: 4999 });

    const result = await controller.handle({ rawBody: signed.rawBody }, signed.signature);

    expect(result).toEqual({ received: true, outcome: "unparsable" });

    const alerts = repository.outboxFor("notifications");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.payload).toMatchObject({
      kind: "webhook-unparsable",
      provider: "TAGADA",
    });

    expect(repository.order().status).toBe("AWAITING_PAYMENT");

    // The alert is a WRITE, so it goes through the dedupe table like every other write on
    // this route — keyed on the digest of the signed bytes, and typed so the §7 `derived`
    // audit can exclude it from the count of real events.
    expect(repository.providerEvents).toHaveLength(1);
    expect(repository.providerEvents[0]?.type).toBe("webhook/unparsable");
    expect(repository.providerEvents[0]?.derived).toBe(true);
    expect(repository.providerEvents[0]?.id.startsWith("unparsable:")).toBe(true);
  });

  it("alerts ONCE however many times the same unparsable body is replayed", async () => {
    // The alert used to be an unbounded side effect: its own transaction, outside
    // `runOnceForEvent`, ahead of the freshness check. One captured delivery replayed N
    // times paged an operator N times, forever, at zero cost to the replayer. Measured at
    // 3 POSTs -> 3 notification rows.
    const signed = buildSignedTagadaEvent({ type: 12345, amount: 4999 });

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = await controller.handle({ rawBody: signed.rawBody }, signed.signature);
      expect(result.outcome).toBe("unparsable");
    }

    expect(repository.outboxFor("notifications")).toHaveLength(1);
    expect(repository.providerEvents).toHaveLength(1);
  });

  it("gives DIFFERENT unparsable bodies different alerts", async () => {
    // Dedupe must not degrade into "one alert ever". A genuinely new broken shape is new
    // information and has to page.
    const first = buildSignedTagadaEvent({ type: 12345 });
    const second = buildSignedTagadaEvent({ type: 67890 });

    await controller.handle({ rawBody: first.rawBody }, first.signature);
    await controller.handle({ rawBody: second.rawBody }, second.signature);

    expect(repository.outboxFor("notifications")).toHaveLength(2);
    expect(repository.providerEvents).toHaveLength(2);
  });

  it("answers 200 { unparsable } for a major-unit float amount", async () => {
    // `.int()` is the unit assertion. 49.99 never reaches a handler.
    const signed = buildSignedTagadaEvent(paymentSucceededEvent({ amount: 49.99 }));

    const result = await controller.handle({ rawBody: signed.rawBody }, signed.signature);

    expect(result.outcome).toBe("unparsable");
    expect(repository.order().status).toBe("AWAITING_PAYMENT");
  });
});

// ---------------------------------------------------------------------------
// Step 7 — the replay window
// ---------------------------------------------------------------------------

describe("TagadaWebhookController — replay window", () => {
  it("rejects an occurredAt outside +/- 300 s as stale, changing nothing", async () => {
    const stale = new Date(Date.now() - 301_000).toISOString();
    const signed = buildSignedTagadaEvent(paymentSucceededEvent({ occurredAt: stale }));

    const result = await controller.handle({ rawBody: signed.rawBody }, signed.signature);

    expect(result).toEqual({ received: true, outcome: "stale" });
    expect(repository.order().status).toBe("AWAITING_PAYMENT");
    expect(repository.providerEvents).toHaveLength(0);
  });

  it("rejects a FUTURE-dated event outside the window too", async () => {
    const future = new Date(Date.now() + 301_000).toISOString();
    const signed = buildSignedTagadaEvent(paymentSucceededEvent({ occurredAt: future }));

    expect((await controller.handle({ rawBody: signed.rawBody }, signed.signature)).outcome).toBe(
      "stale",
    );
  });

  it("accepts an event just inside the window", async () => {
    const fresh = new Date(Date.now() - 299_000).toISOString();
    const signed = buildSignedTagadaEvent(paymentSucceededEvent({ occurredAt: fresh }));

    expect((await controller.handle({ rawBody: signed.rawBody }, signed.signature)).outcome).toBe(
      "applied",
    );
  });

  it("rejects a body whose createdAt is stale even when occurredAt is fresh", async () => {
    // Both fields are covered by the SAME HMAC, so neither is more trustworthy than the
    // other. Reading `occurredAt ?? createdAt` judged the body on whichever field came
    // first and waved through a payload that contradicted itself about when it happened.
    const signed = buildSignedTagadaEvent(
      paymentSucceededEvent({
        occurredAt: new Date().toISOString(),
        createdAt: new Date(Date.now() - 400_000).toISOString(),
      }),
    );

    const result = await controller.handle({ rawBody: signed.rawBody }, signed.signature);

    expect(result.outcome).toBe("stale");
    expect(repository.order().status).toBe("AWAITING_PAYMENT");
  });

  it("accepts a body whose two timestamps are BOTH inside the window", async () => {
    const signed = buildSignedTagadaEvent(
      paymentSucceededEvent({
        occurredAt: new Date().toISOString(),
        createdAt: new Date(Date.now() - 1_000).toISOString(),
      }),
    );

    expect((await controller.handle({ rawBody: signed.rawBody }, signed.signature)).outcome).toBe(
      "applied",
    );
  });

  it("does NOT reject an event that carries no timestamp at all", async () => {
    // Conditional by design: the SDK ships no CRM event type, so we cannot require a
    // field we have not proven exists. ProviderEvent carries the replay defence here.
    const body = paymentSucceededEvent();
    delete body["occurredAt"];

    const signed = buildSignedTagadaEvent(body);

    expect((await controller.handle({ rawBody: signed.rawBody }, signed.signature)).outcome).toBe(
      "applied",
    );
  });
});

// ---------------------------------------------------------------------------
// Steps 8-9 — dedupe and act
// ---------------------------------------------------------------------------

describe("TagadaWebhookController — dedupe and correlation", () => {
  it("answers 200 { duplicate } for a replayed delivery, and runs the handler once", async () => {
    const signed = buildSignedTagadaEvent(paymentSucceededEvent());

    const first = await controller.handle({ rawBody: signed.rawBody }, signed.signature);
    const second = await controller.handle({ rawBody: signed.rawBody }, signed.signature);

    expect(first.outcome).toBe("applied");
    expect(second.outcome).toBe("duplicate");
    expect(repository.handlerRuns).toBe(1);
    expect(repository.providerEvents).toHaveLength(1);
    expect(repository.committedReservationOrders).toHaveLength(1);
  });

  it("answers 200 { unmatched } for an event carrying no correlation key", async () => {
    const body = paymentSucceededEvent();
    delete body["checkoutToken"];
    delete body["orderId"];

    const signed = buildSignedTagadaEvent(body);

    const result = await controller.handle({ rawBody: signed.rawBody }, signed.signature);

    expect(result).toEqual({ received: true, outcome: "unmatched" });
    expect(repository.order().status).toBe("AWAITING_PAYMENT");
  });

  it("answers 200 { ignored } for an event type it does not handle", async () => {
    const signed = buildSignedTagadaEvent(
      paymentSucceededEvent({ type: "checkout/initiated" }),
    );

    expect((await controller.handle({ rawBody: signed.rawBody }, signed.signature)).outcome).toBe(
      "ignored",
    );
  });

  it("parks a mismatched amount in PAYMENT_MISMATCH and still answers 200", async () => {
    const signed = buildSignedTagadaEvent(paymentSucceededEvent({ amount: 1 }));

    const result = await controller.handle({ rawBody: signed.rawBody }, signed.signature);

    expect(result.outcome).toBe("applied");
    expect(repository.order().status).toBe("PAYMENT_MISMATCH");
    expect(repository.committedReservationOrders).toHaveLength(0);
  });

  it("tolerates the data.object envelope layout", async () => {
    const inner = paymentSucceededEvent();
    const signed = buildSignedTagadaEvent({
      id: inner["id"],
      type: inner["type"],
      data: { object: inner },
    });

    expect((await controller.handle({ rawBody: signed.rawBody }, signed.signature)).outcome).toBe(
      "applied",
    );
  });

  it("tolerates the AppEvent payload layout", async () => {
    const inner = paymentSucceededEvent();
    const signed = buildSignedTagadaEvent({
      id: inner["id"],
      eventType: "s_payment_succeeded",
      createdAt: new Date().toISOString(),
      payload: inner,
    });

    expect((await controller.handle({ rawBody: signed.rawBody }, signed.signature)).outcome).toBe(
      "applied",
    );
  });

  it("REFUSES to settle when the layers disagree on a settlement-critical key", async () => {
    // The flattener lets an inner layer win — the right default for a genuinely nested
    // event object. But a silent win on `amount` would settle the order against whichever
    // copy sat deepest, a figure decided by layer depth rather than by the schema, and the
    // §6 amount check would be comparing our total against the buried copy. The module's
    // rule everywhere else is that an unresolved discrepancy about money goes to an
    // operator, never to a silent settlement — so a settlement-critical layer conflict is
    // refused, not applied.
    const logger = createLogger({ level: "silent", nodeEnv: "test", serviceName: "api" });
    const errors = vi.spyOn(logger, "error");

    const conflicted = new TagadaWebhookController(
      new TagadaWebhookService(repository, new TransitionTableOrderState(), logger),
      parseServerEnv(TEST_ENV),
      logger,
    );

    const inner = paymentSucceededEvent();
    const signed = buildSignedTagadaEvent({
      ...inner,
      // The wrapper claims one figure; the event object claims another.
      amount: 1,
      data: { object: { amount: 4999 } },
    });

    const result = await conflicted.handle({ rawBody: signed.rawBody }, signed.signature);

    // Refused: the order does NOT settle on the buried figure — it stays where it was, for
    // an operator to reconcile.
    expect(result.outcome).toBe("conflicted");
    expect(repository.order().status).toBe("AWAITING_PAYMENT");
    expect(repository.committedReservationOrders).toHaveLength(0);

    // The refusal pages an operator, deduped on the body digest like every other write on
    // this route, and typed so the §7 `derived` audit excludes it.
    const alerts = repository.outboxFor("notifications");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.payload).toMatchObject({ kind: "webhook-conflicted", provider: "TAGADA" });
    expect(repository.providerEvents).toHaveLength(1);
    expect(repository.providerEvents[0]?.type).toBe("webhook/conflicted");
    expect(repository.providerEvents[0]?.derived).toBe(true);

    // And the controller reported the disagreement at `error`, because `amount` is
    // settlement-critical. (`recordConflicted` also logs an error for the deduped alert;
    // filter to the controller's own "refusing to act" line so this asserts one source.)
    const reported = errors.mock.calls.filter(
      ([, message]) => typeof message === "string" && message.includes("refusing to act"),
    );

    expect(reported).toHaveLength(1);
    expect(JSON.stringify(reported[0]?.[0])).toContain("amount");
  });

  it("REFUSES a body that contradicts itself about its own event TYPE", async () => {
    // The outer layer says this was a refund; the buried layer says it was a success. The
    // innermost value wins by depth, so this used to dispatch `applySettlement` and mark
    // the order PAID on a body that also claimed to be a refund — with a `warn` as the
    // only trace, because `type` was absent from SETTLEMENT_CRITICAL_KEYS while
    // `refundedAmount` was on it. `type` decides whether money is settled at all, and it
    // also feeds the derived dedupe identity, so the ambiguity has to reach an operator.
    const inner = paymentSucceededEvent();
    const signed = buildSignedTagadaEvent({
      ...inner,
      type: "payment/refunded",
      payload: { type: "payment/succeeded" },
    });

    const result = await controller.handle({ rawBody: signed.rawBody }, signed.signature);

    expect(result.outcome).toBe("conflicted");
    expect(repository.order().status).toBe("AWAITING_PAYMENT");
    expect(repository.order().status).not.toBe("PAID");
    expect(repository.committedReservationOrders).toHaveLength(0);

    const alerts = repository.outboxFor("notifications");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.payload).toMatchObject({
      kind: "webhook-conflicted",
      provider: "TAGADA",
      conflicts: ["type"],
    });
  });

  it("replayed conflicting bodies alert exactly once", async () => {
    // The alert is a WRITE, so it rides the dedupe table keyed on the body digest — a
    // captured self-contradictory delivery replayed N times must page once, not N times.
    const inner = paymentSucceededEvent();
    const signed = buildSignedTagadaEvent({
      ...inner,
      amount: 1,
      data: { object: { amount: 4999 } },
    });

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = await controller.handle({ rawBody: signed.rawBody }, signed.signature);
      expect(result.outcome).toBe("conflicted");
    }

    expect(repository.outboxFor("notifications")).toHaveLength(1);
    expect(repository.providerEvents).toHaveLength(1);
  });
});
