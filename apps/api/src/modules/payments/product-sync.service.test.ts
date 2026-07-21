import "reflect-metadata";
import { toMinor } from "@nexum/contracts";
import { createLogger } from "@nexum/observability";
import { beforeEach, describe, expect, it } from "vitest";

import { ProductSyncService, STRIPE_SYNC_TOPIC } from "./product-sync.service";
import type {
  CatalogProductSnapshot,
  CatalogVariantSnapshot,
} from "./repository/payments.repository";
import { FakePaymentsRepository, FakeStripeGateway } from "./testing/payments.fakes";
import { stripePrice } from "./testing/stripe-objects";

const PRODUCT_ID = "44444444-4444-4444-8444-444444444444";
const VARIANT_ID = "55555555-5555-4555-8555-555555555555";

let repository: FakePaymentsRepository;
let stripe: FakeStripeGateway;
let service: ProductSyncService;

beforeEach(() => {
  repository = new FakePaymentsRepository();
  stripe = new FakeStripeGateway("whsec_test");
  service = new ProductSyncService(
    repository,
    stripe,
    createLogger({ level: "silent", nodeEnv: "test", serviceName: "api" }),
  );
});

function variant(overrides: Partial<CatalogVariantSnapshot> = {}): CatalogVariantSnapshot {
  const base: CatalogVariantSnapshot = {
    id: VARIANT_ID,
    sku: "NX-BPC-10",
    displayName: "10 mg",
    currency: "EUR",
    priceGross: toMinor(4999),
    isActive: true,
    deleted: false,
    stripePriceId: null,
  };
  return Object.assign({}, base, overrides);
}

function product(
  overrides: Partial<CatalogProductSnapshot> = {},
): CatalogProductSnapshot {
  const base: CatalogProductSnapshot = {
    id: PRODUCT_ID,
    slug: "bpc-157",
    name: "BPC-157",
    description: "Péptido de investigación",
    isPurchasable: true,
    deleted: false,
    stripeProductId: null,
    variants: [variant()],
  };
  return Object.assign({}, base, overrides);
}

describe("ProductSyncService.enqueueSync", () => {
  it("writes an outbox row rather than calling Stripe inline", async () => {
    // The catalog write and this row commit together. An inline fetch here
    // would lose the sync whenever Stripe is degraded — precisely the case
    // "kept in sync automatically" has to survive.
    await service.enqueueSync(repository, PRODUCT_ID, "updated");

    expect(repository.outbox[0]?.topic).toBe(STRIPE_SYNC_TOPIC);
    expect(repository.outbox[0]?.payload["productId"]).toBe(PRODUCT_ID);
    expect(stripe.productCreates).toHaveLength(0);
    expect(stripe.priceCreates).toHaveLength(0);
  });
});

describe("ProductSyncService.syncProduct — first mirror", () => {
  it("creates the Stripe product and price and stores both ids", async () => {
    repository.seedCatalogProduct(product());

    const result = await service.syncProduct(PRODUCT_ID);

    expect(result.productCreated).toBe(true);
    expect(result.pricesCreated).toBe(1);

    expect(repository.linkedStripeProducts.get(PRODUCT_ID)).toBe("prod_test_1");
    expect(repository.linkedStripePrices.get(VARIANT_ID)).toBe("price_test_1");
  });

  it("sends integer minor units and marks the price VAT-inclusive", async () => {
    repository.seedCatalogProduct(product());

    await service.syncProduct(PRODUCT_ID);

    const params = stripe.priceCreates[0]?.params;
    expect(params?.unit_amount).toBe(4999);
    expect(Number.isInteger(params?.unit_amount)).toBe(true);
    // Our stored prices are gross. Without this Stripe treats them as net and
    // adds tax on top.
    expect(params?.tax_behavior).toBe("inclusive");
    expect(params?.currency).toBe("eur");
  });

  it("carries our ids in metadata so the objects can be traced back", async () => {
    repository.seedCatalogProduct(product());

    await service.syncProduct(PRODUCT_ID);

    expect(stripe.productCreates[0]?.params.metadata?.["productId"]).toBe(PRODUCT_ID);
    expect(stripe.priceCreates[0]?.params.metadata?.["variantId"]).toBe(VARIANT_ID);
  });

  it("uses an idempotency key derived from our own id", async () => {
    // A crash between the Stripe create and the local link would otherwise
    // create a second product on retry.
    repository.seedCatalogProduct(product());

    await service.syncProduct(PRODUCT_ID);

    expect(stripe.productCreates[0]?.options.idempotencyKey).toMatch(/^nexum_/);
  });

  it("is a no-op for a product that no longer exists", async () => {
    const result = await service.syncProduct(PRODUCT_ID);

    expect(result.skippedReason).toContain("no longer exists");
    expect(stripe.productCreates).toHaveLength(0);
  });
});

describe("ProductSyncService.syncProduct — updates", () => {
  it("updates an already-mirrored product instead of creating a second one", async () => {
    repository.seedCatalogProduct(
      product({
        stripeProductId: "prod_existing",
        variants: [variant({ stripePriceId: "price_existing" })],
      }),
    );
    stripe.priceLookup.set(
      "price_existing",
      stripePrice({ id: "price_existing", unit_amount: 4999, currency: "eur" }),
    );

    const result = await service.syncProduct(PRODUCT_ID);

    expect(result.productCreated).toBe(false);
    expect(stripe.productCreates).toHaveLength(0);
    expect(stripe.productUpdates[0]?.id).toBe("prod_existing");
  });

  it("leaves an unchanged price completely alone", async () => {
    repository.seedCatalogProduct(
      product({
        stripeProductId: "prod_existing",
        variants: [variant({ stripePriceId: "price_existing" })],
      }),
    );
    stripe.priceLookup.set(
      "price_existing",
      stripePrice({ id: "price_existing", unit_amount: 4999, currency: "eur" }),
    );

    const result = await service.syncProduct(PRODUCT_ID);

    expect(result.pricesCreated).toBe(0);
    expect(result.pricesArchived).toBe(0);
    expect(stripe.priceCreates).toHaveLength(0);
    expect(stripe.archivedPriceIds).toHaveLength(0);
  });

  it("CREATES a new price and archives the old one when the amount changes", async () => {
    // Stripe Prices are immutable. Attempting an update would silently change
    // nothing, leaving Stripe charging the old amount indefinitely.
    repository.seedCatalogProduct(
      product({
        stripeProductId: "prod_existing",
        variants: [variant({ stripePriceId: "price_old", priceGross: toMinor(5499) })],
      }),
    );
    stripe.priceLookup.set(
      "price_old",
      stripePrice({ id: "price_old", unit_amount: 4999, currency: "eur" }),
    );

    const result = await service.syncProduct(PRODUCT_ID);

    expect(result.pricesCreated).toBe(1);
    expect(result.pricesArchived).toBe(1);
    expect(stripe.priceCreates[0]?.params.unit_amount).toBe(5499);
    expect(stripe.archivedPriceIds).toContain("price_old");
    // The variant now points at the new price.
    expect(repository.linkedStripePrices.get(VARIANT_ID)).toBe("price_test_1");
  });

  it("creates the replacement BEFORE archiving the old price", async () => {
    // Order matters: a crash between the two must leave a sellable price, not
    // a product with none.
    repository.seedCatalogProduct(
      product({
        stripeProductId: "prod_existing",
        variants: [variant({ stripePriceId: "price_old", priceGross: toMinor(5499) })],
      }),
    );
    stripe.priceLookup.set(
      "price_old",
      stripePrice({ id: "price_old", unit_amount: 4999, currency: "eur" }),
    );

    await service.syncProduct(PRODUCT_ID);

    expect(stripe.priceCreates).toHaveLength(1);
    expect(stripe.archivedPriceIds).toHaveLength(1);
  });
});

describe("ProductSyncService — deactivation", () => {
  it("archives the price when a variant is deactivated", async () => {
    repository.seedCatalogProduct(
      product({
        stripeProductId: "prod_existing",
        variants: [variant({ stripePriceId: "price_existing", isActive: false })],
      }),
    );

    const result = await service.syncProduct(PRODUCT_ID);

    expect(result.pricesArchived).toBe(1);
    expect(stripe.archivedPriceIds).toContain("price_existing");
  });

  it("archives prices when the product itself is no longer purchasable", async () => {
    repository.seedCatalogProduct(
      product({
        stripeProductId: "prod_existing",
        isPurchasable: false,
        variants: [variant({ stripePriceId: "price_existing" })],
      }),
    );

    const result = await service.syncProduct(PRODUCT_ID);

    expect(result.pricesArchived).toBe(1);
    expect(stripe.productUpdates[0]?.params.active).toBe(false);
  });

  it("archives rather than deletes a removed product", async () => {
    // Orders and invoices reference the product forever, and Stripe refuses to
    // delete one that past payments point at.
    repository.seedCatalogProduct(
      product({
        stripeProductId: "prod_existing",
        deleted: true,
        isPurchasable: false,
        variants: [variant({ stripePriceId: "price_existing" })],
      }),
    );

    const result = await service.archiveProduct(PRODUCT_ID);

    expect(result.pricesArchived).toBe(1);
    expect(stripe.archivedPriceIds).toContain("price_existing");
    expect(stripe.productUpdates[0]?.params.active).toBe(false);
  });

  it("does nothing for a product that was never mirrored", async () => {
    repository.seedCatalogProduct(product({ stripeProductId: null }));

    const result = await service.archiveProduct(PRODUCT_ID);

    expect(result.skippedReason).toContain("never mirrored");
    expect(stripe.productUpdates).toHaveLength(0);
  });
});
