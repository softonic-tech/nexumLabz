import { z } from "zod";

/**
 * Parsing for what `tagada.payments.refund()` gives back.
 *
 * WHY THIS FILE EXISTS AT ALL. The SDK declares `payments.refund()` as returning
 * `unknown` — not a widening we chose, its own declaration — and ships no type
 * describing the response body. `TagadaGateway.createRefund` therefore returns
 * `unknown`, and nothing in this codebase may consume that value directly. This
 * schema is the single place it is turned into something typed.
 *
 * RECORDED DEVIATION — THIS IS TOLERANT, NOT `.strict()`.
 * It is the same deviation, for the same reason, that the webhook envelope
 * records (integration contract §5). `.strict()` is for OUR request DTOs, where
 * we own the shape and an unknown key is a caller error. This shape is
 * TagadaPay's, ships no SDK type, and is uncaptured — so `.strict()` here would
 * mean the first additive vendor field throws mid-refund, AFTER the money has
 * already moved and BEFORE our ledger row is written. That is the single worst
 * possible failure in this module: a refund that happened at the provider and
 * never happened in our database.
 *
 * The property the rule exists for is still delivered. Nothing unvalidated
 * reaches a caller: the only value that escapes is `providerRefundId`, and it
 * escapes only after being validated as a non-empty string within a length bound
 * the database column can hold. Everything else is discarded.
 *
 * SAFE FAILURE DIRECTION (spike S3, "what does a real refund response look
 * like"). An unrecognised shape yields `providerRefundId: null`, and the refund
 * is still recorded, the balance still moves, the order still transitions. We
 * lose the provider's handle for later reconciliation — recoverable by hand —
 * rather than losing the refund itself. When one real response is captured, the
 * branch it matches can be promoted and the others deleted; a capture can only
 * narrow this, never invalidate it.
 */

/**
 * A provider refund identifier.
 *
 * Length-bounded because it is written to a database column, and unbounded
 * vendor input reaching a write is how a string overflow becomes an outage.
 */
const refundIdSchema = z.string().trim().min(1).max(128);

/** `{ id: "ref_..." }` — the shape the SDK's own examples imply. */
const directShape = z.object({ id: refundIdSchema }).strip();

/** `{ refund: { id: "ref_..." } }` — a single-resource envelope. */
const nestedShape = z.object({ refund: z.object({ id: refundIdSchema }).strip() }).strip();

/**
 * `{ refunds: [{ id: "ref_..." }] }` — plausible because the REQUEST takes an
 * array (`PaymentRefundParams.paymentIds: string[]`), so a batched response is
 * its natural counterpart. We only ever send ONE payment id, so if this branch
 * matches, element zero is the refund we asked for.
 */
const listShape = z
  .object({ refunds: z.array(z.object({ id: refundIdSchema }).strip()).min(1) })
  .strip();

export interface TagadaRefundResult {
  /**
   * `null` when the response carried no id we could recognise. NEVER an empty
   * string: an empty provider id stored in the ledger reads as "we have a
   * handle" while being useless, which is worse than an honest null.
   */
  readonly providerRefundId: string | null;
}

/**
 * Total by construction: `parse` on this schema cannot throw.
 *
 * That is deliberate and is the whole point — see the deviation note above. The
 * input is `z.unknown()`, every branch is a `safeParse`, and the fall-through is
 * an explicit `null`.
 */
export const tagadaRefundResultSchema = z
  .unknown()
  .transform((raw): TagadaRefundResult => ({ providerRefundId: extractRefundId(raw) }));

function extractRefundId(raw: unknown): string | null {
  const direct = directShape.safeParse(raw);
  if (direct.success) {
    return direct.data.id;
  }

  const nested = nestedShape.safeParse(raw);
  if (nested.success) {
    return nested.data.refund.id;
  }

  const list = listShape.safeParse(raw);
  if (list.success) {
    const first = list.data.refunds[0];
    return first === undefined ? null : first.id;
  }

  return null;
}
