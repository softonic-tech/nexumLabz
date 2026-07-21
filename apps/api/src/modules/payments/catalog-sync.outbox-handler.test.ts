import { describe, expect, it } from "vitest";

import { CATALOG_TOPICS } from "../catalog/catalog.events";
import type { OutboxMessage } from "../outbox/outbox.types";
import {
  CATALOG_SYNC_TOPICS,
  CatalogSyncOutboxHandler,
  createCatalogSyncHandlers,
  type ProductCatalogSync,
} from "./catalog-sync.outbox-handler";
import { PROVIDER_SYNC_TOPIC, type ProductSyncResult } from "./product-sync.service";

const NO_OP_RESULT: ProductSyncResult = {
  productId: "p1",
  providerProductId: "prod_tagada_1",
  productCreated: false,
  variantsMirrored: 0,
  variantsVerified: 0,
  variantsUnverified: 0,
  skippedReason: null,
};

/** Records which product-sync method was called with which id. */
class FakeProductSync implements ProductCatalogSync {
  readonly synced: string[] = [];
  readonly archived: string[] = [];
  /** Set to make the mirror refuse, as it does on an unrepairable divergence. */
  failure: Error | null = null;

  syncProduct(productId: string): Promise<ProductSyncResult> {
    if (this.failure !== null) {
      return Promise.reject(this.failure);
    }
    this.synced.push(productId);
    return Promise.resolve(NO_OP_RESULT);
  }

  archiveProduct(productId: string): Promise<ProductSyncResult> {
    this.archived.push(productId);
    return Promise.resolve(NO_OP_RESULT);
  }
}

function message(topic: string, payload: unknown): OutboxMessage {
  return { id: "msg-1", topic, payload, attempts: 1 };
}

describe("CatalogSyncOutboxHandler", () => {
  it("mirrors a product on a create/update event", async () => {
    const sync = new FakeProductSync();
    const handler = new CatalogSyncOutboxHandler(
      CATALOG_TOPICS.productUpdated,
      "sync",
      sync,
    );

    await handler.handle(
      { productId: "prod-42", slug: "creatine", actorId: null },
      message(CATALOG_TOPICS.productUpdated, {}),
    );

    expect(sync.synced).toEqual(["prod-42"]);
    expect(sync.archived).toEqual([]);
  });

  it("archives a product on an archive event", async () => {
    const sync = new FakeProductSync();
    const handler = new CatalogSyncOutboxHandler(
      CATALOG_TOPICS.productArchived,
      "archive",
      sync,
    );

    await handler.handle(
      { productId: "prod-9", slug: "gone", actorId: "admin-1" },
      message(CATALOG_TOPICS.productArchived, {}),
    );

    expect(sync.archived).toEqual(["prod-9"]);
    expect(sync.synced).toEqual([]);
  });

  it("resolves a variant event to its product id (re-read, never a snapshot)", async () => {
    // The payload's prices are deliberately ignored: the service re-reads the
    // live row, so a retried job can never push last week's price.
    const sync = new FakeProductSync();
    const handler = new CatalogSyncOutboxHandler(
      CATALOG_TOPICS.variantPriceChanged,
      "sync",
      sync,
    );

    await handler.handle(
      {
        productId: "prod-7",
        variantId: "var-3",
        sku: "CRE-500",
        actorId: null,
        currency: "EUR",
        previousPriceGross: 1999,
        priceGross: 2499,
      },
      message(CATALOG_TOPICS.variantPriceChanged, {}),
    );

    expect(sync.synced).toEqual(["prod-7"]);
  });

  it("reads the intent from the payload on the provider-sync topic", async () => {
    const sync = new FakeProductSync();
    const handler = new CatalogSyncOutboxHandler(
      PROVIDER_SYNC_TOPIC,
      "from-reason",
      sync,
    );

    await handler.handle(
      { action: "sync-product", productId: "prod-1", reason: "deleted" },
      message(PROVIDER_SYNC_TOPIC, {}),
    );
    await handler.handle(
      { action: "sync-product", productId: "prod-2", reason: "updated" },
      message(PROVIDER_SYNC_TOPIC, {}),
    );

    expect(sync.archived).toEqual(["prod-1"]);
    expect(sync.synced).toEqual(["prod-2"]);
  });

  it("throws (dead-letters) on a payload with no productId, rather than swallowing it", async () => {
    const sync = new FakeProductSync();
    const handler = new CatalogSyncOutboxHandler(
      CATALOG_TOPICS.productUpdated,
      "sync",
      sync,
    );

    await expect(
      handler.handle({ slug: "nope" }, message(CATALOG_TOPICS.productUpdated, {})),
    ).rejects.toThrow(/productId/);
    expect(sync.synced).toEqual([]);
  });

  it("propagates a mirror failure so the row retries and then dead-letters", async () => {
    // The mirror is load-bearing: a variant the provider cannot price is a
    // variant that cannot be sold. Swallowing this would hide it completely.
    const sync = new FakeProductSync();
    sync.failure = new Error("VARIANT_REPRICE_UNSUPPORTED");
    const handler = new CatalogSyncOutboxHandler(
      CATALOG_TOPICS.variantPriceChanged,
      "sync",
      sync,
    );

    await expect(
      handler.handle(
        { productId: "prod-7", variantId: "var-3", sku: "X", actorId: null },
        message(CATALOG_TOPICS.variantPriceChanged, {}),
      ),
    ).rejects.toThrow("VARIANT_REPRICE_UNSUPPORTED");
  });
});

describe("createCatalogSyncHandlers", () => {
  it("mints exactly one handler per sync topic and never for inventory", () => {
    const handlers = createCatalogSyncHandlers(new FakeProductSync());
    const topics = handlers.map((handler) => handler.topic);

    expect(new Set(topics).size).toBe(topics.length); // no duplicate topic
    expect([...topics].sort()).toEqual([...CATALOG_SYNC_TOPICS].sort());
    // Stock is ours, not the payment provider's — an inventory adjustment must
    // not trigger a provider write.
    expect(topics).not.toContain(CATALOG_TOPICS.inventoryAdjusted);
  });

  it("covers the direct re-mirror topic, which previously had no consumer", () => {
    const topics = createCatalogSyncHandlers(new FakeProductSync()).map(
      (handler) => handler.topic,
    );

    expect(topics).toContain(PROVIDER_SYNC_TOPIC);
  });
});
