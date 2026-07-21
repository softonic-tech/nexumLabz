import { z } from "zod";

/**
 * Inbound TagadaPay CRM webhook payloads, validated at the boundary.
 *
 * The SDK ships NO type for a CRM webhook body (contract §0 E7) — `types/webhooks.d.ts`
 * declares only the endpoint-*registration* record. Everything here is therefore derived
 * from the CRM event-log entity (`AppEvent`) and the two sibling planes that do ship
 * envelopes, and every field is `.optional()` unless the handler genuinely cannot work
 * without it. That optionality is the point: a captured live delivery can only ever
 * NARROW this contract, never invalidate it.
 */

// ---------------------------------------------------------------------------
// Envelope flattening
// ---------------------------------------------------------------------------

/**
 * Merge the three envelope layouts TagadaPay is known to use into one flat view.
 *
 * The SDK ships no CRM event type (§0 E7), so we cannot know which layout arrives.
 * `AppEvent` nests under `payload`; the processing and dashboard planes nest under
 * `data.object`. Inner layers win over outer ones — a nested `id` is the event object's
 * own id, which is more specific than anything a wrapper repeats.
 *
 * PURE AND TOTAL. Takes `unknown`, never throws, returns a plain record. Anything that is
 * not an object contributes nothing.
 */
export function flattenTagadaEnvelope(input: unknown): Record<string, unknown> {
  const merged: Record<string, unknown> = {};

  // Outer first, inner last: the later layer wins. `envelopeLayerConflicts`
  // below reports every key where that "winning" actually discarded a DIFFERENT
  // value, so the override is never silent.
  for (const layer of envelopeLayers(input)) {
    Object.assign(merged, layer);
  }

  return merged;
}

/**
 * Keys that may never be copied out of an inbound body, at any envelope depth.
 *
 * THIS IS A BOUNDARY-INTEGRITY CONTROL, NOT HOUSEKEEPING — deleting it reopens a
 * confirmed hole. `JSON.parse` creates `__proto__` as an OWN data property, and object
 * spread copies it as one; `Object.assign` in the flattener then writes it through
 * `[[Set]]`, which invokes the `Object.prototype.__proto__` SETTER and replaces the
 * prototype of the merged record. zod reads inherited properties, so fields that came
 * from no declared envelope layer — including `amount` and `currency` — parse cleanly
 * into `TagadaWebhookEnvelope` and reach `verifySettlement`.
 *
 * Both compensating controls were blind to it, which is the part that makes it worth a
 * named constant: `envelopeLayerConflicts` iterates `Object.entries(layer)` and
 * `logUnknownEnvelopeKeys` iterates `Object.keys(flattened)`, and neither enumerates an
 * inherited key. Measured, not theorised — a body of
 * `{"type":"payment/succeeded","cartToken":"…","__proto__":{"amount":999999,"currency":"EUR"}}`
 * flattened to `Object.keys() === ["type","cartToken"]` while `flat.amount === 999999`,
 * parsed successfully, and reported zero conflicts. The concrete consequence: a delivery
 * carrying NO amount — which `tagada-webhook.service.ts` is emphatic must land in
 * PAYMENT_MISMATCH, because absence is never agreement — could be made to SETTLE by
 * appending a `__proto__` object.
 *
 * Reaching it requires the signing secret, so it is not a forgery vector; it is data of
 * unknown provenance crossing a boundary that exists to stop exactly that, with the audit
 * trail saying nothing. Filtering at the copy is what makes the flattened record contain
 * only own, enumerable, layer-sourced keys — which is the property the two compensating
 * controls already assume and now actually have. `constructor` and `prototype` carry no
 * such setter and are harmless today; they are filtered alongside because the invariant
 * worth stating is "no inbound key may address the object model", not "no `__proto__`".
 */
const FORBIDDEN_ENVELOPE_KEYS: readonly string[] = ["__proto__", "constructor", "prototype"];

/**
 * The envelope layers, outermost first.
 *
 * Kept as one function so `flattenTagadaEnvelope` and `envelopeLayerConflicts`
 * can never disagree about which layers exist or in what order they win.
 */
function envelopeLayers(input: unknown): readonly Record<string, unknown>[] {
  const asRecord = (value: unknown): Record<string, unknown> => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return {};
    }

    // The ONLY assertion of its kind in this integration: a widening of a value already
    // proven, on the line above, to be a non-null non-array object. It is not an `any`,
    // and it discards no checking — every field read out of the result is read through
    // zod below.
    const source = value as Record<string, unknown>;
    const copied: Record<string, unknown> = {};

    // An explicit own-key loop rather than `{ ...source }`: the spread would copy
    // `__proto__` as an own data property and hand it to `Object.assign`, which is the
    // whole mechanism described on FORBIDDEN_ENVELOPE_KEYS above.
    for (const key of Object.keys(source)) {
      if (FORBIDDEN_ENVELOPE_KEYS.includes(key)) {
        continue;
      }

      copied[key] = source[key];
    }

    return copied;
  };

  const root = asRecord(input);
  const data = asRecord(root["data"]);
  const dataObject = asRecord(data["object"]);
  const payload = asRecord(root["payload"]);

  return [root, data, dataObject, payload];
}

/**
 * Keys carrying DIFFERENT values at more than one envelope depth.
 *
 * The merge lets an inner layer override an outer one, which is the right
 * default — a nested `id` is the event object's own and is more specific than
 * anything a wrapper repeats. What is NOT acceptable is that happening silently
 * to `amount`, `currency` or a correlation key: the settlement check in §6 would
 * then be comparing our total against whichever copy happened to sit deepest,
 * and nothing in the logs would say so. `logUnknownEnvelopeKeys` cannot catch it
 * either — it deliberately suppresses the wrapper keys the layering rides on.
 *
 * So the conflict is reported instead of assumed away. Pure and total, like the
 * flattener: it takes `unknown`, never throws, and decides nothing.
 *
 * Values are compared by `JSON.stringify` rather than by reference so a wrapper
 * repeating an identical nested object is not reported as drift. Both layers are
 * already known to be JSON-derived, so there are no cycles to trip on; an
 * unstringifiable value is treated as a conflict, which is the loud direction.
 */
export function envelopeLayerConflicts(input: unknown): readonly string[] {
  const seen = new Map<string, string>();
  const conflicts = new Set<string>();

  const stableise = (value: unknown): string => {
    try {
      return JSON.stringify(value) ?? "undefined";
    } catch {
      return `<unserialisable:${String(value)}>`;
    }
  };

  for (const layer of envelopeLayers(input)) {
    for (const [key, value] of Object.entries(layer)) {
      const encoded = stableise(value);
      const previous = seen.get(key);

      if (previous === undefined) {
        seen.set(key, encoded);
        continue;
      }

      if (previous !== encoded) {
        conflicts.add(key);
      }
    }
  }

  return [...conflicts];
}

/**
 * Envelope keys where a silent layer override would change what we charge, which order we
 * charge it against, or WHETHER WE CHARGE AT ALL.
 *
 * A conflict on one of these is logged at `error`, not `warn` — it means two
 * parts of one signed body disagree about the money or the identity of the
 * order, and the flattener picked one of them.
 *
 * `type` IS A MEMBER, and its omission was a real defect rather than an oversight in
 * cataloguing. It is the discriminant `resolveHandler` switches on to choose between
 * settling, failing and refunding, and `providerEventKey` hashes it into the derived
 * dedupe identity — so a body reading `{"type":"payment/refunded", …, "payload":{"type":
 * "payment/succeeded"}}` had the inner layer win by depth, reported the conflict as
 * NON-critical, and went on to SETTLE an order whose outer layer said it was a refund,
 * with a warning as the only trace. Treating `refundedAmount` as settlement-critical while
 * the field that decides whether money is settled at all was not is the inconsistency
 * this closes: the module's rule is that an unresolved discrepancy about money reaches an
 * operator, never a silent settlement, and nothing is more about the money than which
 * handler runs.
 *
 * `status` is deliberately NOT a member. No handler branches on it — it is descriptive
 * metadata that only feeds the derived dedupe key — so a conflict there cannot redirect
 * money; it is reported at `warn` like any other drift.
 */
export const SETTLEMENT_CRITICAL_KEYS: readonly string[] = [
  "id",
  "type",
  "amount",
  "currency",
  "refundedAmount",
  "checkoutToken",
  "cartToken",
  "orderId",
  "paymentId",
];

// ---------------------------------------------------------------------------
// Event types
// ---------------------------------------------------------------------------

/** Slash-format CRM event types this system acts on. Everything else is ACKed and ignored. */
export const HANDLED_EVENT_TYPES = [
  "payment/succeeded",
  "payment/failed",
  "payment/rejected",
  "payment/refunded",
  "order/paid",
  "order/failed",
  "order/refunded",
] as const;

export const handledEventTypeSchema = z.enum(HANDLED_EVENT_TYPES);
export type HandledEventType = z.infer<typeof handledEventTypeSchema>;

export function isHandledEventType(type: string): type is HandledEventType {
  return handledEventTypeSchema.safeParse(type).success;
}

// ---------------------------------------------------------------------------
// Field schemas
// ---------------------------------------------------------------------------

/**
 * The correlation keys, all optional, at least one required.
 *
 * `.optional()` on all three is deliberate and is the reason a captured live delivery can
 * only narrow this contract, never invalidate it: nothing in the SDK types proves which
 * of the three a CRM webhook carries (§3). The `.refine` is what turns "we do not know
 * which" into "we will not act on none".
 */
export const correlationSchema = z
  .object({
    checkoutToken: z.string().min(1).max(255).optional(),
    cartToken: z.string().min(1).max(255).optional(),
    orderId: z.string().min(1).max(128).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.checkoutToken !== undefined ||
      value.cartToken !== undefined ||
      value.orderId !== undefined,
    {
      message:
        "Event carries no usable correlation key (checkoutToken, cartToken, orderId)",
    },
  );

/**
 * Money, as reported by Tagada.
 *
 * `.int()` IS THE UNIT ASSERTION. The CRM plane documents no unit for `Payment.amount`
 * (§0 E9) — unlike the processing plane, which names its fields `amountMinor`. We treat
 * it as integer minor units, matching our own ledger, and refuse a float outright. If
 * Tagada in fact reports major units, `49.99` fails `.int()` and `4999` vs a `499900`
 * expectation fails the equality in §6 — either way EVERY order lands in
 * PAYMENT_MISMATCH on the first live transaction. That is the correct failure direction:
 * loud, immediate, unmissable, and no money is misapplied. DO NOT add a configurable
 * scale factor to "fix" it; a scale factor is a knob that can silently disable the only
 * check standing between us and a mispriced charge.
 */
export const reportedAmountSchema = z.number().int().nonnegative().max(2_147_483_647);

// ---------------------------------------------------------------------------
// The envelope
// ---------------------------------------------------------------------------

/**
 * `.strip()` (zod default), NOT `.strict()` — a recorded exception to engineering rule 2.
 *
 * `.strict()` exists for OUR request DTOs, where we own the shape and an unknown field is
 * either an attack or a client bug. This envelope's shape is owned by TagadaPay, ships no
 * type in the SDK (§0 E7), and has not been captured from a live delivery. `.strict()`
 * here means the first additive field TagadaPay ever ships turns every inbound payment
 * notification into a rejection and stalls every order in AWAITING_PAYMENT — a
 * self-inflicted outage triggered by a change we cannot see coming and did not cause.
 *
 * `.strip()` delivers the property the rule exists to guarantee: NOTHING UNVALIDATED
 * REACHES A HANDLER, because every field a handler reads is one this schema declared and
 * parsed. Unknown keys are dropped at the boundary, not trusted.
 *
 * The visibility `.strict()` would have bought is bought instead by
 * `logUnknownEnvelopeKeys` in tagada-webhook.controller.ts, which warns once per unseen
 * top-level key. An additive vendor field is visible within minutes and breaks nothing.
 *
 * Every OTHER schema in this file — and every nested object — is `.strict()`.
 */
export const tagadaWebhookEnvelopeSchema = z.object({
  /** Vendor event id when present — the ProviderEvent primary key. See §7. */
  id: z.string().min(1).max(128).optional(),

  /** Slash-format on the CRM plane. Unknown values are ACKed and ignored, not rejected. */
  type: z.string().min(1).max(64),

  /** ISO-8601. Drives the §4.3 replay window when present. */
  occurredAt: z.string().datetime({ offset: true }).optional(),
  createdAt: z.string().datetime({ offset: true }).optional(),

  checkoutToken: z.string().min(1).max(255).optional(),
  cartToken: z.string().min(1).max(255).optional(),
  orderId: z.string().min(1).max(128).optional(),

  paymentId: z.string().min(1).max(128).optional(),
  status: z.string().min(1).max(64).optional(),

  amount: reportedAmountSchema.optional(),
  currency: z.string().length(3).optional(),

  refundedAmount: reportedAmountSchema.optional(),

  card: z
    .object({
      brand: z.string().min(1).max(32).optional(),
      last4: z.string().length(4).optional(),
    })
    .strict()
    .optional(),

  failureCode: z.string().min(1).max(64).optional(),
  failureMessage: z.string().min(1).max(500).optional(),
});

export type TagadaWebhookEnvelope = z.infer<typeof tagadaWebhookEnvelopeSchema>;

/**
 * `payment/succeeded` and `order/paid` may only settle an order if these are present.
 *
 * THIS IS THE ENFORCED CONTROL, not a description of one: `verifySettlement` in
 * `tagada-webhook.service.ts` parses through it rather than re-testing
 * `amount !== undefined && currency !== undefined` by hand. A schema that
 * documents a rule nobody executes is worse than no schema — it reads as a
 * guarantee while the real check drifts beside it.
 */
export const settlementSchema = tagadaWebhookEnvelopeSchema
  .pick({ amount: true, currency: true })
  .required();

export type ReportedSettlement = z.infer<typeof settlementSchema>;

/** The top-level keys this system knows about. Anything else is vendor drift. */
export const KNOWN_ENVELOPE_KEYS: readonly string[] = Object.keys(
  tagadaWebhookEnvelopeSchema.shape,
);
