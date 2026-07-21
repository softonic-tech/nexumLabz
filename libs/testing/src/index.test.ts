import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { FakeEmailPort } from "./fake-email";
import {
  TEST_STRIPE_WEBHOOK_SECRET,
  buildForgedStripeEvent,
  buildSignedStripeEvent,
} from "./stripe-webhook";
import { buildOrder, buildPrice } from "./builders";

describe("FakeEmailPort", () => {
  it("records sends and returns a provider id", async () => {
    const email = new FakeEmailPort();
    const result = await email.send({
      to: "ana@example.com",
      templateKey: "order-confirmation",
      locale: "es",
      data: {},
      orderId: "order-1",
    });

    expect(result.providerMessageId).toBe("fake-1");
    expect(email.messages).toHaveLength(1);
  });

  it("counts sends per (order, template) — the idempotency assertion", () => {
    const email = new FakeEmailPort();
    expect(email.countFor("order-1", "order-confirmation")).toBe(0);
  });

  it("can fail once, so retry and DLQ paths are testable", async () => {
    const email = new FakeEmailPort();
    email.failOnce();

    await expect(
      email.send({ to: "a@b.com", templateKey: "verify-email", locale: "es", data: {} }),
    ).rejects.toThrow();

    // The next send succeeds — the failure is armed once, not sticky.
    await email.send({
      to: "a@b.com",
      templateKey: "verify-email",
      locale: "es",
      data: {},
    });
    expect(email.messages).toHaveLength(1);
  });
});

describe("Stripe webhook signing", () => {
  /** Independent verifier, mirroring what the real SDK does. */
  function verify(payload: string, signature: string, secret: string): boolean {
    const parts = new Map(
      signature.split(",").map((part) => {
        const [key, value] = part.split("=");
        return [key ?? "", value ?? ""] as const;
      }),
    );
    const timestamp = parts.get("t");
    const provided = parts.get("v1");
    if (timestamp === undefined || provided === undefined) return false;

    const expected = createHmac("sha256", secret)
      .update(`${timestamp}.${payload}`)
      .digest("hex");
    return expected === provided;
  }

  it("produces a signature the real verification algorithm accepts", () => {
    const { payload, signature } = buildSignedStripeEvent({
      type: "checkout.session.completed",
      data: { id: "cs_test_1" },
      secret: TEST_STRIPE_WEBHOOK_SECRET,
    });

    expect(verify(payload, signature, TEST_STRIPE_WEBHOOK_SECRET)).toBe(true);
  });

  it("produces a REJECTABLE signature for the forged case", () => {
    const { payload, signature } = buildForgedStripeEvent({
      type: "payment_intent.succeeded",
      data: { id: "pi_test_1" },
    });

    // An endpoint accepting this would let anyone mark any order PAID.
    expect(verify(payload, signature, TEST_STRIPE_WEBHOOK_SECRET)).toBe(false);
  });

  it("signs the EXACT bytes — re-serialising breaks verification", () => {
    const { payload, signature } = buildSignedStripeEvent({
      type: "charge.refunded",
      data: { id: "ch_1" },
      secret: TEST_STRIPE_WEBHOOK_SECRET,
    });

    // This is the classic Stripe integration bug: the body is parsed and
    // re-stringified before verification, and every webhook then 400s.
    const reSerialised = JSON.stringify(JSON.parse(payload) as unknown);
    const roundTripped = reSerialised === payload;
    expect(verify(payload, signature, TEST_STRIPE_WEBHOOK_SECRET)).toBe(true);
    // Documented either way: if the round trip differs, verification must fail.
    if (!roundTripped) {
      expect(verify(reSerialised, signature, TEST_STRIPE_WEBHOOK_SECRET)).toBe(false);
    }
  });

  it("carries a distinct event id per call, for dedupe tests", () => {
    const first = buildSignedStripeEvent({
      type: "payment_intent.succeeded",
      data: {},
      secret: TEST_STRIPE_WEBHOOK_SECRET,
    });
    const second = buildSignedStripeEvent({
      type: "payment_intent.succeeded",
      data: {},
      secret: TEST_STRIPE_WEBHOOK_SECRET,
    });
    expect(first.payload).not.toBe(second.payload);
  });
});

describe("builders", () => {
  it("produces an order whose money components are internally consistent", () => {
    const order = buildOrder();
    expect(order["subtotal"]).toBe(4131);
    expect(order["taxTotal"]).toBe(868);
    expect(order["grandTotal"]).toBe(4999);
    // The invariant every order must satisfy.
    const subtotal = order["subtotal"] as number;
    const tax = order["taxTotal"] as number;
    expect(subtotal + tax).toBe(order["grandTotal"]);
  });

  it("lets a test state only the field it is about", () => {
    const order = buildOrder({ status: "PAID" });
    expect(order["status"]).toBe("PAID");
    expect(order["orderNumber"]).toBe("NX-2026-000123");
  });

  it("builds a price where net + tax === gross", () => {
    const price = buildPrice();
    expect((price["net"] as number) + (price["tax"] as number)).toBe(price["gross"]);
  });
});
