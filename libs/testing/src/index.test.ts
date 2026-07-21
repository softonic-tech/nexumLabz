import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { FakeEmailPort } from "./fake-email";
import {
  TEST_TAGADA_WEBHOOK_SECRET,
  buildForgedTagadaEvent,
  buildSignedTagadaEvent,
} from "./tagada-webhook";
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

describe("TagadaPay webhook signing", () => {
  /**
   * An INDEPENDENT reimplementation of the CRM verification algorithm.
   *
   * Deliberately not the builder's own helper: a test that verifies with the
   * same function it signs with proves only that the function is deterministic.
   * This mirrors what the API's `verifyTagadaSignature` does — require the
   * `sha256=` scheme, HMAC-SHA256 the RAW BODY ALONE, compare hex.
   */
  function verify(payload: string, signature: string, secret: string): boolean {
    if (!signature.startsWith("sha256=")) return false;
    const provided = signature.slice("sha256=".length);
    const expected = createHmac("sha256", secret)
      .update(Buffer.from(payload, "utf8"))
      .digest("hex");
    return expected === provided;
  }

  it("produces a signature the real verification algorithm accepts", () => {
    const { payload, signature } = buildSignedTagadaEvent({
      type: "payment/succeeded",
      paymentId: "tgd_pay_1",
    });

    expect(verify(payload, signature, TEST_TAGADA_WEBHOOK_SECRET)).toBe(true);
  });

  it("uses the sha256= scheme the CRM plane requires", () => {
    const { signature } = buildSignedTagadaEvent({ type: "order/paid" });

    expect(signature.startsWith("sha256=")).toBe(true);
    // Hex, lowercase, and a full SHA-256 digest — 64 characters.
    expect(signature.slice("sha256=".length)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("produces a REJECTABLE signature for the forged case", () => {
    const { payload, signature } = buildForgedTagadaEvent({
      type: "payment/succeeded",
      paymentId: "tgd_pay_1",
    });

    // An endpoint accepting this would let anyone mark any order PAID. On this
    // plane the signature is the entire security boundary.
    expect(verify(payload, signature, TEST_TAGADA_WEBHOOK_SECRET)).toBe(false);
  });

  it("signs the EXACT bytes — a JSON round trip must not be assumed to verify", () => {
    const { payload, signature } = buildSignedTagadaEvent({
      type: "payment/refunded",
      // Ordered so a re-serialisation has something to reorder, and carrying a
      // non-ASCII value so unicode escaping differences can show up too.
      zeta: 1,
      alpha: "café",
      refundedAmount: 4999,
    });

    expect(verify(payload, signature, TEST_TAGADA_WEBHOOK_SECRET)).toBe(true);

    const reSerialised = JSON.stringify(JSON.parse(payload) as unknown);
    if (reSerialised !== payload) {
      expect(verify(reSerialised, signature, TEST_TAGADA_WEBHOOK_SECRET)).toBe(false);
    }
  });

  it("exposes rawBody as the same bytes it signed", () => {
    const { payload, rawBody } = buildSignedTagadaEvent({ type: "order/paid" });

    // The controller reads `request.rawBody`; if these ever differ, every suite
    // would be verifying a different byte sequence than it POSTed.
    expect(rawBody.toString("utf8")).toBe(payload);
  });

  it("binds NO timestamp into the signed material", () => {
    // Not an omission — the CRM HMAC covers the body alone, so a fake that
    // invented a timestamp would imply a replay defence the transport does not
    // provide. The ProviderEvent dedupe table is that defence instead.
    const { payload } = buildSignedTagadaEvent({ type: "payment/succeeded" });
    const parsed: unknown = JSON.parse(payload);

    expect(parsed).toEqual({ type: "payment/succeeded" });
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
