import { z } from "zod";

import { CATALOG_TOPICS } from "../catalog/catalog.events";
import type { OutboxHandler, OutboxMessage } from "../outbox/outbox.types";
import type { ProductSyncResult } from "./product-sync.service";

/**
 * The narrow slice of `ProductSyncService` this consumer drives. Depending on a
 * port rather than the concrete service keeps the handler unit-testable with a
 * trivial fake and no cast — `ProductSyncService` satisfies it structurally.
 */
export interface ProductStripeSync {
  syncProduct(productId: string): Promise<ProductSyncResult>;
  archiveProduct(productId: string): Promise<ProductSyncResult>;
}

/**
 * THE MISSING CONSUMER for the one-way Stripe catalog mirror.
 *
 * CatalogModule already commits a `catalog.product.*` / `catalog.variant.*`
 * outbox row inside the SAME transaction as every catalog write (products.
 * service.ts `emit`), which is what makes "the product changed AND Stripe will
 * be told" atomic. What was missing was anything that read those rows back:
 * `OUTBOX_HANDLERS` bound only the `email` consumer, so every catalog event was
 * written to a table and abandoned, and a product only ever reached Stripe
 * through a manual admin re-sync. Creating or editing a product in the admin
 * dashboard therefore did NOT create or update a Stripe Product or Price —
 * directly contradicting "Stripe kept in sync automatically".
 *
 * This handler closes that gap by driving `ProductSyncService`, which owns the
 * actual Stripe calls (immutable Prices, archive-not-delete, idempotency keys).
 *
 * ONE INSTANCE PER TOPIC. The dispatcher routes by exact topic and refuses two
 * handlers for one topic, so a single object cannot claim several topics; the
 * factory below mints one bound instance per catalog topic instead. All of them
 * delegate to the same service, which is idempotent — re-running a sync when
 * nothing changed performs no Stripe writes beyond a no-op update, so the
 * at-least-once outbox is safe.
 *
 * PAYLOAD IS RE-READ, NOT TRUSTED. The event carries only the product id; the
 * service loads the live product row and mirrors that. A stale snapshot in a
 * retried job can never push last week's price to Stripe.
 */

/**
 * Every catalog event payload carries the product id — product events directly,
 * variant events alongside the variant id. `passthrough` because the extra
 * fields (slug, variantId, actorId, price deltas) are irrelevant here: the
 * product id is the only fact this consumer needs.
 */
const productRefSchema = z.object({ productId: z.string().min(1) }).passthrough();

/** How a given catalog topic maps onto the mirror. */
type SyncAction = "sync" | "archive";

export class StripeSyncOutboxHandler implements OutboxHandler {
  constructor(
    readonly topic: string,
    private readonly action: SyncAction,
    private readonly productSync: ProductStripeSync,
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

    if (this.action === "archive") {
      // A locally archived product is ARCHIVED in Stripe, never deleted — past
      // orders and invoices reference it forever.
      await this.productSync.archiveProduct(parsed.data.productId);
      return;
    }

    await this.productSync.syncProduct(parsed.data.productId);
  }
}

/**
 * The exhaustive set of catalog topics that mirror to Stripe, and how.
 *
 * `inventory.adjusted` is deliberately absent: stock is not a Stripe concept, so
 * a stock change must not trigger a Stripe write. Publish/unpublish/restore all
 * map to `sync` — `ProductSyncService` sets the Stripe product's `active` flag
 * and archives or (re)creates Prices from the live purchasable state — while a
 * hard archive maps to `archive`.
 */
const STRIPE_SYNC_ACTIONS: Readonly<Record<string, SyncAction>> = {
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
};

/** The catalog topics this consumer handles, exposed for tests and diagnostics. */
export const STRIPE_SYNC_TOPICS: readonly string[] = Object.keys(STRIPE_SYNC_ACTIONS);

/** Mint one bound handler per catalog topic, all driving the same service. */
export function createStripeSyncHandlers(
  productSync: ProductStripeSync,
): readonly OutboxHandler[] {
  return Object.entries(STRIPE_SYNC_ACTIONS).map(
    ([topic, action]) => new StripeSyncOutboxHandler(topic, action, productSync),
  );
}
