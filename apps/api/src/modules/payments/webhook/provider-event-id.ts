import { createHash } from "node:crypto";

import type { TagadaWebhookEnvelope } from "./tagada-webhook.schemas";

export interface ProviderEventKey {
  readonly id: string;
  /** False when TagadaPay supplied the id; true when we synthesised it. */
  readonly derived: boolean;
}

/**
 * The dedupe identity for one inbound CRM webhook.
 *
 * PREFERRED PATH — a vendor-supplied `id`. Used verbatim. The idempotency guarantee is
 * then exactly as strong as the Stripe integration's was: TagadaPay assigns one id per
 * logical event, every redelivery repeats it, and the primary-key violation inside the
 * transaction collapses the duplicate atomically.
 *
 * FALLBACK PATH — a composite fingerprint of the event's SETTLEMENT-RELEVANT CONTENT,
 * prefixed `derived:`.
 *
 * ==========================================================================
 * NO TIMESTAMP IS IN THE MATERIAL. THAT IS THE WHOLE POINT — DO NOT ADD ONE.
 * ==========================================================================
 *
 * The approved spec's composite was (eventType, paymentId, status, timestamp), and a
 * timestamp in a dedupe key DEFEATS THE KEY. A dedupe identity has to be stable across
 * redelivery, and a redelivery is precisely the moment a sender is most likely to stamp a
 * fresh time: the same logical `payment/succeeded` re-sent one second later hashed to a
 * different key, was not recognised as a duplicate, and was applied a second time.
 * Deduplication was silently absent in exactly the case it exists for — measured, not
 * theorised (two sequential posts, two `provider_event` rows). Since the CRM plane binds
 * no timestamp into its signature, `provider_event` is the ONLY unconditional replay
 * defence in the system; a key that changes on redelivery is not a defence at all.
 *
 * What replaces it is the event's financial content: type, correlation, payment, status,
 * amount, currency, refunded total. Two things follow, and the second is why dropping the
 * timestamp does not simply trade one failure for another:
 *
 *   - A REDELIVERY hashes identically, because none of those fields is regenerated.
 *   - TWO GENUINELY DISTINCT EVENTS that would once have shared a second-resolution
 *     timestamp now differ, because `refundedAmount` is TagadaPay's CUMULATIVE refunded
 *     total (that is how `reconcileRefund` uses it) — so a second partial refund in the
 *     same second reports a strictly larger figure and gets its own key.
 *
 * FIELDS ARE LABELLED AND JSON-ENCODED, not concatenated. The previous `.join("")` had no
 * separator at all, so (paymentId "ab", status "c") and (paymentId "a", status "bc")
 * produced the same material and the second event was SILENTLY DISCARDED as a duplicate.
 * `JSON.stringify` of a labelled tuple makes every boundary unambiguous and escapes any
 * value that tries to forge one.
 *
 * ==========================================================================
 * IT IS STILL WEAKER THAN A REAL EVENT ID. READ THIS BEFORE RELYING ON IT.
 * ==========================================================================
 *
 * A fingerprint is derived from CONTENT; an id is assigned by the SENDER. Two residual
 * weaknesses, both narrower than before but neither eliminated:
 *
 *   1. IT COLLIDES ON EVENTS WITH IDENTICAL CONTENT. Two real events that agree on every
 *      field above are indistinguishable to us, and the second is treated as a duplicate.
 *      This is now confined to genuinely identical payloads — and for the one case that
 *      matters, refunds, it is SELF-CORRECTING: `reconcileRefund` converges on Tagada's
 *      cumulative `refundedAmount` rather than adding a delta, so a discarded event is
 *      re-derived from the next one that reports a higher total.
 *
 *   2. IT DEGRADES WHEN FIELDS ARE ABSENT. Every input is `.optional()` (the SDK proves
 *      none of them exist), so a payload carrying only `type` yields a key shared by every
 *      event of that type. Nothing can be done about that here; it is an argument for
 *      spike gate S1, not for a weaker key.
 *
 * WHY THIS IS SURVIVABLE, AND ONLY WHY. Every handler is INDEPENDENTLY idempotent —
 * `isRedundantTransition` plus the order state machine make a re-applied `paid` a logged
 * no-op rather than a second settlement, and that guard is only sound because
 * `findOrderByProviderReference` takes a `FOR UPDATE` row lock, so the read-then-write is
 * atomic against a concurrent delivery. The dedupe table is the first line of defence, not
 * the only one. That is precisely why weakening handler idempotency, the state machine or
 * the order row lock is forbidden while any row in `provider_event` has `derived = true`.
 *
 * MEASURE IT, DO NOT ASSUME IT:
 *
 *     SELECT derived, count(*) FROM provider_event
 *     WHERE type <> 'webhook/unparsable' GROUP BY derived;
 *
 * (The `type` filter excludes the raw-body digests written by `recordUnparsable`, which
 * are synthesised by construction and would otherwise show up as a false positive.)
 *
 * A zero count for `true` means TagadaPay supplies ids and this entire fallback is dead
 * code that should be deleted along with this comment. A non-zero count means the
 * weaknesses above are LIVE IN PRODUCTION and the composite must be escalated with
 * TagadaPay support (see spike gate S1). Do not delete this comment while that count is
 * unknown.
 */
export function providerEventKey(event: TagadaWebhookEnvelope): ProviderEventKey {
  if (event.id !== undefined) {
    return { id: event.id, derived: false };
  }

  // Labelled and JSON-encoded so field boundaries are unambiguous. A tuple of pairs,
  // not an object, because object key order is a property of the literal rather than
  // of the data and this material must be reproducible from the definition alone.
  const material = JSON.stringify([
    ["type", event.type],
    ["checkoutToken", event.checkoutToken ?? null],
    ["cartToken", event.cartToken ?? null],
    ["orderId", event.orderId ?? null],
    ["paymentId", event.paymentId ?? null],
    ["status", event.status ?? null],
    ["amount", event.amount ?? null],
    ["currency", event.currency ?? null],
    ["refundedAmount", event.refundedAmount ?? null],
  ]);

  // 8 + 56 = 64 characters, inside the column width with room to spare.
  return {
    id: `derived:${createHash("sha256").update(material).digest("hex").slice(0, 56)}`,
    derived: true,
  };
}
