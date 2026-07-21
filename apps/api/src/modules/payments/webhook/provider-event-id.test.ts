import { describe, expect, it } from "vitest";

import { providerEventKey } from "./provider-event-id";
import { tagadaWebhookEnvelopeSchema, type TagadaWebhookEnvelope } from "./tagada-webhook.schemas";

/** Build an envelope THROUGH the schema, so the fixtures cannot drift from what parses. */
function envelope(input: Record<string, unknown>): TagadaWebhookEnvelope {
  return tagadaWebhookEnvelopeSchema.parse(input);
}

const OCCURRED_AT = "2026-07-21T10:00:00.000Z";

describe("providerEventKey", () => {
  it("uses a vendor-supplied id verbatim and records derived: false", () => {
    const key = providerEventKey(
      envelope({ id: "evt_tgd_0001", type: "payment/succeeded" }),
    );

    expect(key).toEqual({ id: "evt_tgd_0001", derived: false });
  });

  it("synthesises a derived: true key when the vendor sends no id", () => {
    const key = providerEventKey(
      envelope({
        type: "payment/succeeded",
        paymentId: "tgd_pay_1",
        status: "captured",
        occurredAt: OCCURRED_AT,
      }),
    );

    expect(key.derived).toBe(true);
    expect(key.id.startsWith("derived:")).toBe(true);
    // The column is VarChar(128); staying at 64 leaves room and keeps the key
    // indexable. Truncating a dedupe key is a duplicate payment.
    expect(key.id.length).toBe(64);
    expect(key.id.length).toBeLessThanOrEqual(64);
  });

  it("is deterministic for identical inputs", () => {
    const input = {
      type: "payment/refunded",
      paymentId: "tgd_pay_9",
      status: "refunded",
      occurredAt: OCCURRED_AT,
    };

    expect(providerEventKey(envelope(input)).id).toBe(
      providerEventKey(envelope({ ...input })).id,
    );
  });

  it("differs when ANY ONE of the composite inputs differs", () => {
    const base = {
      type: "payment/succeeded",
      checkoutToken: "chk_1",
      cartToken: "11111111-1111-4111-8111-111111111111",
      orderId: "tgd_order_1",
      paymentId: "tgd_pay_1",
      status: "captured",
      amount: 4999,
      currency: "EUR",
      refundedAmount: 0,
    };

    const baseKey = providerEventKey(envelope(base)).id;

    const variants = [
      { ...base, type: "payment/failed" },
      { ...base, checkoutToken: "chk_2" },
      { ...base, cartToken: "22222222-2222-4222-8222-222222222222" },
      { ...base, orderId: "tgd_order_2" },
      { ...base, paymentId: "tgd_pay_2" },
      { ...base, status: "declined" },
      { ...base, amount: 5000 },
      { ...base, currency: "USD" },
      { ...base, refundedAmount: 1000 },
    ];

    const keys = variants.map((variant) => providerEventKey(envelope(variant)).id);

    for (const key of keys) {
      expect(key).not.toBe(baseKey);
    }

    expect(new Set(keys).size).toBe(variants.length);
  });

  it("IS STABLE ACROSS A REDELIVERY THAT REGENERATES THE TIMESTAMP", () => {
    // THE DEFECT THIS ASSERTION EXISTS TO PREVENT, measured before the fix: the
    // same logical event re-sent one second later hashed to a different key, was
    // not seen as a duplicate, and was APPLIED A SECOND TIME. A dedupe identity
    // that changes on redelivery is not a dedupe identity — and since the CRM
    // plane binds no timestamp into its signature, `provider_event` is the only
    // unconditional replay defence there is.
    const logicalEvent = {
      type: "payment/succeeded",
      checkoutToken: "chk_1",
      paymentId: "tgd_pay_D",
      status: "captured",
      amount: 4999,
      currency: "EUR",
    };

    const first = providerEventKey(
      envelope({ ...logicalEvent, occurredAt: "2026-07-21T10:00:00.000Z" }),
    );
    const redelivered = providerEventKey(
      envelope({ ...logicalEvent, occurredAt: "2026-07-21T10:00:01.000Z" }),
    );
    const viaCreatedAt = providerEventKey(
      envelope({ ...logicalEvent, createdAt: "2026-07-21T11:30:00.000Z" }),
    );
    const withNoTimestamp = providerEventKey(envelope(logicalEvent));

    expect(redelivered.id).toBe(first.id);
    expect(viaCreatedAt.id).toBe(first.id);
    expect(withNoTimestamp.id).toBe(first.id);
  });

  it("does not let two fields blur into one another at the boundary", () => {
    // The material used to be `.join("")` with NO separator, so
    // (paymentId "ab", status "c") and (paymentId "a", status "bc") produced
    // identical bytes and the second genuine event was SILENTLY DISCARDED as a
    // duplicate. Labelled, JSON-encoded fields make every boundary explicit.
    const left = providerEventKey(
      envelope({ type: "payment/succeeded", paymentId: "ab", status: "c" }),
    );
    const right = providerEventKey(
      envelope({ type: "payment/succeeded", paymentId: "a", status: "bc" }),
    );

    expect(left.id).not.toBe(right.id);
  });

  it("distinguishes two partial refunds in the same second by their cumulative total", () => {
    // The old composite collided here — same type, payment, status and
    // second-resolution timestamp — and threw the second one away. TagadaPay
    // reports `refundedAmount` as a CUMULATIVE total (that is how
    // `reconcileRefund` consumes it), so a second refund necessarily reports a
    // strictly larger figure and earns its own key.
    const first = providerEventKey(
      envelope({
        type: "payment/refunded",
        paymentId: "tgd_pay_9",
        status: "partially_refunded",
        refundedAmount: 1000,
      }),
    );
    const second = providerEventKey(
      envelope({
        type: "payment/refunded",
        paymentId: "tgd_pay_9",
        status: "partially_refunded",
        refundedAmount: 2000,
      }),
    );

    expect(first.id).not.toBe(second.id);
  });

  it("DOCUMENTED WEAKNESS: a payload carrying only `type` collides with every event of that type", () => {
    // Not a bug to fix here — a property of the fallback, asserted so it cannot be
    // forgotten. See the comment in provider-event-id.ts, and the
    // `SELECT derived, count(*)` query that decides whether it is live in production.
    const first = providerEventKey(envelope({ type: "payment/succeeded" }));
    const second = providerEventKey(envelope({ type: "payment/succeeded" }));

    expect(first.id).toBe(second.id);
  });
});
