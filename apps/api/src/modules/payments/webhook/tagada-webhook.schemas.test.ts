import { describe, expect, it } from "vitest";

import {
  HANDLED_EVENT_TYPES,
  SETTLEMENT_CRITICAL_KEYS,
  correlationSchema,
  envelopeLayerConflicts,
  flattenTagadaEnvelope,
  isHandledEventType,
  reportedAmountSchema,
  settlementSchema,
  tagadaWebhookEnvelopeSchema,
} from "./tagada-webhook.schemas";

describe("flattenTagadaEnvelope", () => {
  it("is total — anything that is not an object contributes nothing", () => {
    for (const input of [null, undefined, 7, "x", true, [1, 2, 3], Symbol("s")]) {
      expect(() => flattenTagadaEnvelope(input)).not.toThrow();
      expect(flattenTagadaEnvelope(input)).toEqual({});
    }
  });

  it("reads a flat body unchanged", () => {
    expect(flattenTagadaEnvelope({ type: "payment/succeeded", amount: 4999 })).toEqual({
      type: "payment/succeeded",
      amount: 4999,
    });
  });

  it("lifts the AppEvent `payload` layout", () => {
    const flat = flattenTagadaEnvelope({
      id: "evt_1",
      eventType: "s_payment_succeeded",
      payload: { type: "payment/succeeded", amount: 4999 },
    });

    expect(flat["type"]).toBe("payment/succeeded");
    expect(flat["amount"]).toBe(4999);
    expect(flat["id"]).toBe("evt_1");
  });

  it("lifts the `data.object` layout used by both sibling planes", () => {
    const flat = flattenTagadaEnvelope({
      id: "evt_2",
      type: "payment/succeeded",
      data: { object: { amount: 4999, currency: "EUR" } },
    });

    expect(flat["amount"]).toBe(4999);
    expect(flat["currency"]).toBe("EUR");
  });

  it("lets inner layers win — a nested id is the event object's own", () => {
    const flat = flattenTagadaEnvelope({
      id: "outer",
      data: { object: { id: "inner" } },
    });

    expect(flat["id"]).toBe("inner");
  });

  it("ignores an array where an object was expected", () => {
    const flat = flattenTagadaEnvelope({ type: "payment/succeeded", data: [1, 2] });

    expect(flat["type"]).toBe("payment/succeeded");
  });

  // -------------------------------------------------------------------------
  // Prototype-key injection. A CONFIRMED hole, not a hypothetical one.
  // -------------------------------------------------------------------------

  describe("__proto__ injection", () => {
    /**
     * `JSON.parse` is what a real delivery goes through, and it is the reason this is
     * reachable at all: it creates `__proto__` as an OWN data property rather than
     * invoking the setter. Building the fixture any other way (an object literal, a
     * spread) would silently test something else.
     */
    function bodyWithProtoKey(): unknown {
      return JSON.parse(
        JSON.stringify({
          type: "payment/succeeded",
          cartToken: "11111111-1111-4111-8111-111111111111",
        }).replace(/}$/, ',"__proto__":{"amount":999999,"currency":"EUR"}}'),
      );
    }

    it("does not let a __proto__ key smuggle settlement fields into the envelope", () => {
      const flat = flattenTagadaEnvelope(bodyWithProtoKey());

      // Previously: `Object.assign` wrote `__proto__` through [[Set]], the
      // Object.prototype setter fired, and these two READ as 999999 / "EUR" while
      // `Object.keys` showed only type and cartToken.
      expect(flat["amount"]).toBeUndefined();
      expect(flat["currency"]).toBeUndefined();
      expect(Object.keys(flat)).toEqual(["type", "cartToken"]);
    });

    it("keeps those fields out of the PARSED envelope, so absence stays absence", () => {
      // The consequence that actually costs money: a delivery carrying no amount must land
      // in PAYMENT_MISMATCH. If injected fields survive to here, appending a `__proto__`
      // object makes it settle instead.
      const parsed = tagadaWebhookEnvelopeSchema.safeParse(
        flattenTagadaEnvelope(bodyWithProtoKey()),
      );

      expect(parsed.success).toBe(true);
      expect(parsed.success && parsed.data.amount).toBeUndefined();
      expect(parsed.success && parsed.data.currency).toBeUndefined();
    });

    it("leaves the flattened record's own prototype alone", () => {
      const flat = flattenTagadaEnvelope(bodyWithProtoKey());

      expect(Object.getPrototypeOf(flat)).toBe(Object.prototype);

      // Global pollution was never possible, and must stay impossible.
      const untouched: Record<string, unknown> = {};
      expect(untouched["amount"]).toBeUndefined();
    });

    it("filters the key at EVERY envelope depth, not just the root", () => {
      for (const wrap of [
        (leaf: unknown): unknown => ({ type: "payment/succeeded", payload: leaf }),
        (leaf: unknown): unknown => ({ type: "payment/succeeded", data: { object: leaf } }),
      ]) {
        const leaf: unknown = JSON.parse('{"__proto__":{"amount":999999}}');
        const flat = flattenTagadaEnvelope(wrap(leaf));

        expect(flat["amount"]).toBeUndefined();
      }
    });

    it("agrees with the conflict reporter — both see the same keys", () => {
      // The two compensating controls enumerate OWN keys, so anything the flattener admits
      // that they cannot enumerate is invisible to both by construction. Pinning the
      // agreement is what stops that class of gap reopening.
      const body = bodyWithProtoKey();

      expect(envelopeLayerConflicts(body)).toEqual([]);
      expect(Object.keys(flattenTagadaEnvelope(body))).not.toContain("__proto__");
    });
  });
});

describe("envelopeLayerConflicts", () => {
  it("reports a key whose value differs between layers", () => {
    // The inner value wins in `flattenTagadaEnvelope`. That is the right default, but on
    // `amount` it decides what we compare our grand total against, so it may not be
    // silent.
    const conflicts = envelopeLayerConflicts({
      amount: 1,
      data: { object: { amount: 4999 } },
    });

    expect(conflicts).toEqual(["amount"]);
  });

  it("does NOT report a key a wrapper merely repeats identically", () => {
    // A wrapper echoing the event id is normal envelope plumbing, not drift. Reporting it
    // would train everyone to ignore the report.
    expect(
      envelopeLayerConflicts({ id: "evt_1", data: { object: { id: "evt_1" } } }),
    ).toEqual([]);
  });

  it("compares by value, so identical nested objects are not drift", () => {
    expect(
      envelopeLayerConflicts({
        card: { brand: "visa", last4: "4242" },
        payload: { card: { brand: "visa", last4: "4242" } },
      }),
    ).toEqual([]);

    expect(
      envelopeLayerConflicts({
        card: { brand: "visa", last4: "4242" },
        payload: { card: { brand: "visa", last4: "1111" } },
      }),
    ).toEqual(["card"]);
  });

  it("is total, exactly like the flattener", () => {
    for (const input of [null, undefined, 7, "x", true, [1, 2, 3]]) {
      expect(() => envelopeLayerConflicts(input)).not.toThrow();
      expect(envelopeLayerConflicts(input)).toEqual([]);
    }
  });

  it("treats `type` as settlement-critical — it decides WHICH handler runs", () => {
    // The discriminant `resolveHandler` switches on. A body whose outer layer says
    // `payment/refunded` and whose inner layer says `payment/succeeded` used to settle the
    // order on a `warn`, because `type` was not on the critical list while `refundedAmount`
    // was. Whether money is settled at all is the most settlement-critical question there
    // is.
    expect(SETTLEMENT_CRITICAL_KEYS).toContain("type");

    const conflicts = envelopeLayerConflicts({
      type: "payment/refunded",
      amount: 100,
      currency: "EUR",
      payload: { type: "payment/succeeded" },
    });

    expect(conflicts).toEqual(["type"]);
    expect(conflicts.filter((key) => SETTLEMENT_CRITICAL_KEYS.includes(key))).toEqual(["type"]);
  });

  it("covers every settlement-critical key the flattener can override", () => {
    // If a key can change what we charge or which order we charge it against, a conflict
    // on it must be reportable at `error`. This is the list the controller escalates on.
    for (const key of SETTLEMENT_CRITICAL_KEYS) {
      const conflicts = envelopeLayerConflicts({
        [key]: "outer",
        data: { object: { [key]: "inner" } },
      });

      expect(conflicts).toEqual([key]);
    }
  });
});

describe("tagadaWebhookEnvelopeSchema", () => {
  it("requires a type and nothing else", () => {
    const parsed = tagadaWebhookEnvelopeSchema.safeParse({ type: "payment/succeeded" });

    expect(parsed.success).toBe(true);
  });

  it("rejects a body with no type at all", () => {
    expect(tagadaWebhookEnvelopeSchema.safeParse({ amount: 4999 }).success).toBe(false);
  });

  it("STRIPS unknown top-level keys instead of rejecting them", () => {
    // The one recorded deviation from rule 2. `.strict()` here would mean the first
    // additive field TagadaPay ever ships rejects every payment notification.
    const parsed = tagadaWebhookEnvelopeSchema.safeParse({
      type: "payment/succeeded",
      somethingTagadaAddedNextQuarter: { nested: true },
    });

    expect(parsed.success).toBe(true);
    expect(parsed.success && "somethingTagadaAddedNextQuarter" in parsed.data).toBe(false);
  });

  it("keeps the nested card object STRICT", () => {
    expect(
      tagadaWebhookEnvelopeSchema.safeParse({
        type: "payment/succeeded",
        card: { brand: "visa", last4: "4242", pan: "4242424242424242" },
      }).success,
    ).toBe(false);
  });

  it("requires an ISO-8601 timestamp with an offset", () => {
    expect(
      tagadaWebhookEnvelopeSchema.safeParse({
        type: "payment/succeeded",
        occurredAt: "21/07/2026",
      }).success,
    ).toBe(false);

    expect(
      tagadaWebhookEnvelopeSchema.safeParse({
        type: "payment/succeeded",
        occurredAt: "2026-07-21T10:00:00.000Z",
      }).success,
    ).toBe(true);
  });
});

describe("reportedAmountSchema — .int() IS the unit assertion", () => {
  it("accepts integer minor units", () => {
    expect(reportedAmountSchema.safeParse(4999).success).toBe(true);
    expect(reportedAmountSchema.safeParse(0).success).toBe(true);
  });

  it("REFUSES a major-unit float outright", () => {
    // If TagadaPay reports 49.99 rather than 4999, this is where it stops. The order
    // then lands in PAYMENT_MISMATCH rather than being settled against a number we do
    // not understand. Loud, immediate, no money misapplied.
    expect(reportedAmountSchema.safeParse(49.99).success).toBe(false);
  });

  it("refuses negatives and values beyond an INT4 column", () => {
    expect(reportedAmountSchema.safeParse(-1).success).toBe(false);
    expect(reportedAmountSchema.safeParse(2_147_483_648).success).toBe(false);
  });
});

describe("correlationSchema", () => {
  it("accepts any single key", () => {
    expect(correlationSchema.safeParse({ checkoutToken: "chk_1" }).success).toBe(true);
    expect(correlationSchema.safeParse({ cartToken: "order-uuid" }).success).toBe(true);
    expect(correlationSchema.safeParse({ orderId: "tgd_1" }).success).toBe(true);
  });

  it("refuses an event that carries none of the three", () => {
    expect(correlationSchema.safeParse({}).success).toBe(false);
  });
});

describe("settlementSchema", () => {
  it("requires BOTH amount and currency — absence is never agreement", () => {
    expect(settlementSchema.safeParse({ amount: 4999, currency: "EUR" }).success).toBe(true);
    expect(settlementSchema.safeParse({ amount: 4999 }).success).toBe(false);
    expect(settlementSchema.safeParse({ currency: "EUR" }).success).toBe(false);
    expect(settlementSchema.safeParse({}).success).toBe(false);
  });
});

describe("isHandledEventType", () => {
  it("recognises every declared type and nothing else", () => {
    for (const type of HANDLED_EVENT_TYPES) {
      expect(isHandledEventType(type)).toBe(true);
    }

    expect(isHandledEventType("checkout/initiated")).toBe(false);
    expect(isHandledEventType("payment.succeeded")).toBe(false);
    expect(isHandledEventType("")).toBe(false);
  });
});
