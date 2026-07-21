import { z } from "zod";

import { CATALOG_TOPICS } from "../catalog/catalog.events";
import type { OutboxHandler, OutboxMessage } from "../outbox/outbox.types";
import { PROVIDER_SYNC_TOPIC, type ProductSyncResult } from "./product-sync.service";

/**
 * The narrow slice of `ProductSyncService` this consumer drives. Depending on a
 * port rather than the concrete service keeps the handler unit-testable with a
 * trivial fake and no cast — `ProductSyncService` satisfies it structurally.
 */
export interface ProductCatalogSync {
  syncProduct(productId: string): Promise<ProductSyncResult>;
  archiveProduct(productId: string): Promise<ProductSyncResult>;
}

/**
 * THE CONSUMER for the one-way TagadaPay catalog mirror.
 *
 * CatalogModule commits a `catalog.product.*` / `catalog.variant.*` outbox row
 * inside the SAME transaction as every catalog write (`products.service.ts`
 * `emit`), which is what makes "the product changed AND the provider will be
 * told" atomic. This is the other half: the consumer that reads those rows back
 * and drives `ProductSyncService`, which owns the actual provider calls.
 *
 * WITHOUT IT A VARIANT IS SIMPLY UNBUYABLE. TagadaPay checkout items are
 * `{ variantId, quantity }` with no amount field anywhere, so the provider
 * prices the order from its own catalog. A variant that never reached the
 * mirror has no provider id, and `PaymentsService.startCheckout` refuses to
 * open a session for it. That is why this handler exists and why its failures
 * are loud.
 *
 * ONE INSTANCE PER TOPIC. The dispatcher routes by exact topic and refuses two
 * handlers for one topic, so a single object cannot claim several topics; the
 * factory below mints one bound instance per topic instead. All of them
 * delegate to the same service.
 *
 * SAFELY RETRYABLE, which at-least-once delivery requires. `syncProduct` is
 * idempotent by construction — it re-reads the live row, keys its provider
 * `create` on our own product id, and otherwise performs one identical update
 * plus read-only comparisons — so a redelivered message costs a round trip and
 * changes nothing.
 *
 * PAYLOAD IS RE-READ, NOT TRUSTED. The event carries only the product id; the
 * service loads the live product row and mirrors that. A stale snapshot in a
 * retried job can never push last week's price to the provider. This is also
 * why `catalog.variant.price_changed` carries `previousPriceGross` /
 * `priceGross` and this handler ignores both.
 *
 * FAILURE GOES TO THE DLQ, DELIBERATELY. `ProductSyncService` throws whenever it
 * finds a divergence the SDK gives it no way to repair (a sellable variant with
 * no provider id, a price it cannot push, a variant it cannot deactivate).
 * Those are permanent, not transient, so the retry schedule burns through its
 * attempts and the row lands in /admin/jobs with the reason attached. That is
 * the intended outcome: an operator seeing "this variant cannot be sold at the
 * right price" beats a handler that swallows it and lets the wrong amount be
 * charged.
 */

/**
 * Every catalog event payload carries the product id — product events directly,
 * variant events alongside the variant id. `passthrough` because the extra
 * fields (slug, variantId, actorId, price deltas) are irrelevant here: the
 * product id is the only fact this consumer needs.
 *
 * `reason` is optional and only present on `provider-sync` rows written by
 * `ProductSyncService.enqueueSync`; the catalog topics encode their intent in
 * the topic name instead.
 */
const productRefSchema = z
  .object({
    productId: z.string().min(1),
    reason: z.enum(["created", "updated", "deleted"]).optional(),
  })
  .passthrough();

/**
 * How a given topic maps onto the mirror.
 *
 * `from-reason` exists for `provider-sync`, the one topic whose intent lives in
 * the payload rather than in the topic name — it is a generic "re-mirror this"
 * request, and a delete has to remain distinguishable from an edit.
 */
type SyncAction = "sync" | "archive" | "from-reason";

export class CatalogSyncOutboxHandler implements OutboxHandler {
  constructor(
    readonly topic: string,
    private readonly action: SyncAction,
    private readonly productSync: ProductCatalogSync,
  ) {}

  async handle(payload: unknown, message: OutboxMessage): Promise<void> {
    const parsed = productRefSchema.safeParse(payload);
    if (!parsed.success) {
      // A producer bug, not a transient fault — throwing keeps it visible in the
      // DLQ at /admin/jobs rather than silently marking the row processed.
      throw new Error(
        `Catalog outbox message ${message.id} on "${this.topic}" is missing a productId: ` +
          parsed.error.message,
      );
    }

    const { productId, reason } = parsed.data;
    const archive =
      this.action === "archive" ||
      (this.action === "from-reason" && reason === "deleted");

    if (archive) {
      // A locally archived product is DEACTIVATED at the provider, never
      // deleted — past orders reference it forever, and the SDK exposes no
      // delete at all.
      await this.productSync.archiveProduct(productId);
      return;
    }

    await this.productSync.syncProduct(productId);
  }
}

/**
 * The exhaustive set of topics that mirror to TagadaPay, and how.
 *
 * `inventory.adjusted` is deliberately absent: stock is ours, not the payment
 * provider's, so a stock change must not trigger a provider write.
 * Publish/unpublish/restore all map to `sync` — `ProductSyncService` sets the
 * provider product's `active` flag from the live purchasable state — while a
 * hard archive maps to `archive`.
 */
const CATALOG_SYNC_ACTIONS: Readonly<Record<string, SyncAction>> = {
  [CATALOG_TOPICS.productCreated]: "sync",
  [CATALOG_TOPICS.productUpdated]: "sync",
  [CATALOG_TOPICS.productPublished]: "sync",
  [CATALOG_TOPICS.productUnpublished]: "sync",
  [CATALOG_TOPICS.productArchived]: "archive",
  [CATALOG_TOPICS.productRestored]: "sync",
  [CATALOG_TOPICS.variantCreated]: "sync",
  [CATALOG_TOPICS.variantUpdated]: "sync",
  [CATALOG_TOPICS.variantPriceChanged]: "sync",
  [CATALOG_TOPICS.variantDeactivated]: "sync",
  // Written by `ProductSyncService.enqueueSync`. Registering it closes a real
  // gap: before this, rows on that topic had no consumer at all, so every
  // direct re-mirror request failed routing and dead-lettered.
  [PROVIDER_SYNC_TOPIC]: "from-reason",
};

/** The topics this consumer handles, exposed for tests and diagnostics. */
export const CATALOG_SYNC_TOPICS: readonly string[] = Object.keys(CATALOG_SYNC_ACTIONS);

/** Mint one bound handler per topic, all driving the same service. */
export function createCatalogSyncHandlers(
  productSync: ProductCatalogSync,
): readonly OutboxHandler[] {
  return Object.entries(CATALOG_SYNC_ACTIONS).map(
    ([topic, action]) => new CatalogSyncOutboxHandler(topic, action, productSync),
  );
}
