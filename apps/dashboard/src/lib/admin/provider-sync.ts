import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "@nexum/contracts";

/**
 * Per-product catalog sync status.
 *
 * WHAT THIS IS DERIVED FROM, and why it is not simply "does providerProductId exist":
 * spec §9 makes our API the source of truth and the provider a downstream replica. A
 * product write and an `outbox_message` row commit in ONE transaction, and the
 * catalog-sync worker drains that outbox with backoff and a DLQ. So the honest
 * question the dashboard must answer is not "is there a provider id" but "has the
 * intent to mirror this product reached the provider yet, and did it fail". Those are
 * different: a product can hold a stale `providerProductId` from last week while
 * today's price change sits dead in the DLQ. An indicator keyed on id-presence
 * would render that product as SYNCED, which is precisely backwards.
 *
 * The four states map onto outbox rows for the product's topics:
 *   SYNCED   — no unprocessed rows; the replica matches.
 *   PENDING  — at least one row awaiting its turn or mid-retry.
 *   FAILED   — at least one row with deadAt set; it is in the DLQ and a human
 *              must replay it from /admin/jobs. This is the state the whole
 *              indicator exists for.
 *   NEVER_SYNCED — no provider id and nothing queued. Normal for a DRAFT that has
 *              never been published; alarming for an ACTIVE product.
 *
 * API DEPENDENCY (flagged in followUps): no endpoint serialises this yet.
 * `apps/api/src/modules/catalog/product.mapper.ts` deliberately omits
 * `providerProductId`/`providerVariantId` from every product response, and it is right
 * to — a live provider id is not a thing to spray through a JSON body. The
 * indicator therefore needs a dedicated, id-free projection over the outbox,
 * which is what this schema describes. Until that endpoint lands,
 * `resolveSyncStatus` degrades to UNKNOWN rather than guessing, and the badge
 * says so.
 */

export const providerSyncStateSchema = z.enum([
  "SYNCED",
  "PENDING",
  "FAILED",
  "NEVER_SYNCED",
  /**
   * The API did not report on this product. Explicitly modelled rather than
   * folded into NEVER_SYNCED: "we do not know" and "we know it is not synced"
   * lead an operator to completely different actions, and collapsing them is how
   * a dashboard reports healthy while the DLQ fills up.
   */
  "UNKNOWN",
]);

export type ProviderSyncState = z.infer<typeof providerSyncStateSchema>;

/**
 * The per-product sync record, as the (future) endpoint will return it.
 *
 * Carries NO provider identifiers by design — the operator needs to know whether
 * the mirror is current and what broke, neither of which requires exposing a
 * `prod_…` id to a browser.
 */
export const productSyncStatusSchema = z
  .object({
    productId: idSchema,
    state: providerSyncStateSchema,
    /** Rows still queued for this product. Zero unless state is PENDING. */
    pendingCount: z.number().int().min(0),
    /** Rows in the DLQ for this product. Zero unless state is FAILED. */
    deadCount: z.number().int().min(0),
    /** When the mirror last completed successfully. Null if it never has. */
    lastSyncedAt: isoDateTimeSchema.nullable(),
    /**
     * The most recent failure message, truncated server-side. Shown in a
     * tooltip: an operator staring at a red badge with no reason will retry
     * blindly, which is how a poison message gets replayed forty times.
     */
    lastError: z.string().max(1000).nullable(),
  })
  .strict();

export type ProductSyncStatus = z.infer<typeof productSyncStatusSchema>;

/** A product-id-keyed lookup, as returned alongside an admin product list. */
export const productSyncStatusMapSchema = z.array(productSyncStatusSchema);

/**
 * Resolve the state to render for one product.
 *
 * Takes the whole (possibly absent) collection rather than a single record so
 * the "the API told us nothing about this product" case is handled HERE, once,
 * instead of at every call site with an `?? "SYNCED"` that quietly lies.
 */
export function resolveSyncStatus(
  productId: string,
  statuses: readonly ProductSyncStatus[] | null,
): ProductSyncStatus {
  if (statuses === null) {
    return unknownStatus(productId);
  }

  const found = statuses.find((status) => status.productId === productId);
  return found ?? unknownStatus(productId);
}

function unknownStatus(productId: string): ProductSyncStatus {
  return {
    productId,
    state: "UNKNOWN",
    pendingCount: 0,
    deadCount: 0,
    lastSyncedAt: null,
    lastError: null,
  };
}

/**
 * Whether this state should draw the operator's attention.
 *
 * Only FAILED does. PENDING is the normal steady state of an eventually
 * consistent replica and flagging it would train operators to ignore the
 * indicator entirely — which would then hide the FAILED case it exists for.
 */
export function isSyncActionable(state: ProviderSyncState): boolean {
  return state === "FAILED";
}

export type SyncTone = "positive" | "progress" | "danger" | "neutral";

/** Total map: a new state is a compile error, not an unstyled badge. */
export const PROVIDER_SYNC_TONE: Readonly<Record<ProviderSyncState, SyncTone>> = {
  SYNCED: "positive",
  PENDING: "progress",
  FAILED: "danger",
  NEVER_SYNCED: "neutral",
  UNKNOWN: "neutral",
};

export const PROVIDER_SYNC_LABEL: Readonly<Record<ProviderSyncState, string>> = {
  SYNCED: "Synced",
  PENDING: "Syncing",
  FAILED: "Sync failed",
  NEVER_SYNCED: "Not synced",
  UNKNOWN: "Unknown",
};
