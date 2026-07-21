import { describe, expect, it } from "vitest";

import { CATALOG_TOPICS } from "../catalog/catalog.events";
import type { OutboxMessage } from "../outbox/outbox.types";
import type { ProductSyncResult } from "./product-sync.service";
import {
  STRIPE_SYNC_TOPICS,
  StripeSyncOutboxHandler,
  createStripeSyncHandlers,
  type ProductStripeSync,
} from "./stripe-sync.outbox-handler";

const NO_OP_RESULT: ProductSyncResult = {
  productId: "p1",
  stripeProductId: "prod_1",
  productCreated: false,
  pricesCreated: 0,
  pricesArchived: 0,
  skippedReason: null,
};

/** Records which product-sync method was called with which id. */
class FakeProductSync implements ProductStripeSync {
  readonly synced: string[] = [];
  readonly archived: string[] = [];

  syncProduct(productId: string): Promise<ProductSyncResult> {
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

describe("StripeSyncOutboxHandler", () => {
  it("mirrors a product on a create/update event", async () => {
    const sync = new FakeProductSync();
    const handler = new StripeSyncOutboxHandler(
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
    const handler = new StripeSyncOutboxHandler(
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
    const sync = new FakeProductSync();
    const handler = new StripeSyncOutboxHandler(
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

  it("throws (dead-letters) on a payload with no productId, rather than swallowing it", async () => {
    const sync = new FakeProductSync();
    const handler = new StripeSyncOutboxHandler(
      CATALOG_TOPICS.productUpdated,
      "sync",
      sync,
    );

    await expect(
      handler.handle({ slug: "nope" }, message(CATALOG_TOPICS.productUpdated, {})),
    ).rejects.toThrow(/productId/);
    expect(sync.synced).toEqual([]);
  });
});

describe("createStripeSyncHandlers", () => {
  it("mints exactly one handler per Stripe-sync topic and never for inventory", () => {
    const handlers = createStripeSyncHandlers(new FakeProductSync());
    const topics = handlers.map((handler) => handler.topic);

    expect(new Set(topics).size).toBe(topics.length); // no duplicate topic
    expect([...topics].sort()).toEqual([...STRIPE_SYNC_TOPICS].sort());
    // Stock is not a Stripe concept — an inventory adjustment must not sync.
    expect(topics).not.toContain(CATALOG_TOPICS.inventoryAdjusted);
  });
});
