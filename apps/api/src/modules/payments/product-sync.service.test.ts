import "reflect-metadata";
import { toMinor } from "@nexum/contracts";
import { createLogger } from "@nexum/observability";
import type {
  ProductCreateParams,
  ProductVariant as TagadaProductVariant,
  RequestOptions,
} from "@tagadapay/node-sdk";
import { beforeEach, describe, expect, it } from "vitest";

import {
  PROVIDER_SYNC_TOPIC,
  ProductMirrorIncompleteError,
  ProductSyncService,
  VariantDeactivationUnsupportedError,
  VariantMirrorUnsupportedError,
  VariantRepriceUnsupportedError,
  type CatalogMirrorRepository,
  type CatalogSyncEnqueuer,
} from "./product-sync.service";
import type {
  CatalogProductSnapshot,
  CatalogVariantSnapshot,
  JsonObject,
} from "./repository/payments.repository";
import type { TagadaProductCreateResult } from "./tagada/tagada.gateway";
import { FakeTagadaGateway } from "./testing/fake-tagada.gateway";
import { tagadaProduct } from "./testing/tagada-objects";

const STORE_ID = "store_test";
const PRODUCT_ID = "44444444-4444-4444-8444-444444444444";
const VARIANT_ID = "55555555-5555-4555-8555-555555555555";
const SECOND_VARIANT_ID = "66666666-6666-4666-8666-666666666666";

/**
 * The persistence double.
 *
 * It implements the service's OWN narrow port (`CatalogMirrorRepository`,
 * a `Pick` of the real repository), which is what makes a fake this small
 * honest: it is checked against the same declarations Nest injects, so a rename
 * on the repository breaks this file rather than letting the test pass against
 * a contract the adapter no longer honours.
 */
class FakeCatalogRepository implements CatalogMirrorRepository, CatalogSyncEnqueuer {
  readonly catalog = new Map<string, CatalogProductSnapshot>();
  readonly linkedProducts = new Map<string, string>();
  readonly linkedVariants = new Map<string, string>();
  readonly outbox: { readonly topic: string; readonly payload: JsonObject }[] = [];

  seed(product: CatalogProductSnapshot): void {
    this.catalog.set(product.id, product);
  }

  async findCatalogProduct(productId: string): Promise<CatalogProductSnapshot | null> {
    return this.catalog.get(productId) ?? null;
  }

  async linkProviderProduct(productId: string, providerProductId: string): Promise<void> {
    this.linkedProducts.set(productId, providerProductId);
  }

  async linkProviderVariant(variantId: string, providerVariantId: string): Promise<void> {
    this.linkedVariants.set(variantId, providerVariantId);
  }

  async enqueue(topic: string, payload: JsonObject): Promise<void> {
    this.outbox.push({ topic, payload });
  }
}

let repository: FakeCatalogRepository;
let tagada: FakeTagadaGateway;
let service: ProductSyncService;

beforeEach(() => {
  repository = new FakeCatalogRepository();
  tagada = new FakeTagadaGateway();
  service = new ProductSyncService(
    repository,
    tagada,
    { TAGADA_STORE_ID: STORE_ID },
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
    providerVariantId: null,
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
    providerProductId: null,
    variants: [variant()],
  };
  return Object.assign({}, base, overrides);
}

/**
 * A gateway that returns FEWER variants than it was sent.
 *
 * A subclass rather than a flag on the shared fake: only this file cares about
 * the malformed-response path, and `override` keeps it checked against the real
 * signature exactly as `implements TagadaGateway` does for the parent.
 */
class TruncatingTagadaGateway extends FakeTagadaGateway {
  override async createProduct(
    params: ProductCreateParams,
    options: RequestOptions,
  ): Promise<TagadaProductCreateResult> {
    const full = await super.createProduct(params, options);
    return { id: full.id, variants: full.variants.slice(0, 1) };
  }
}

/** A provider-side variant, as `retrieveProduct` would report it. */
function remoteVariant(
  overrides: Partial<TagadaProductVariant> = {},
): TagadaProductVariant {
  return {
    id: "var_tagada_1",
    name: "10 mg",
    sku: "NX-BPC-10",
    grams: null,
    active: true,
    default: true,
    price: 4999,
    compareAtPrice: null,
    prices: [],
    ...overrides,
  };
}

/** Seed what `retrieveProduct(providerProductId)` will report back. */
function seedRemote(
  providerProductId: string,
  variants: readonly TagadaProductVariant[],
): void {
  tagada.productLookup.set(
    providerProductId,
    tagadaProduct({ id: providerProductId, variants: [...variants] }),
  );
}

describe("ProductSyncService.enqueueSync", () => {
  it("writes an outbox row rather than calling TagadaPay inline", async () => {
    // The catalog write and this row commit together. An inline call here would
    // lose the sync whenever TagadaPay is degraded — and because the provider
    // prices the checkout from its own catalog, a lost sync is an unbuyable
    // variant, not a cosmetic gap.
    await service.enqueueSync(repository, PRODUCT_ID, "updated");

    expect(repository.outbox[0]?.topic).toBe(PROVIDER_SYNC_TOPIC);
    expect(repository.outbox[0]?.payload["productId"]).toBe(PRODUCT_ID);
    expect(tagada.productCreates).toHaveLength(0);
  });

  it("carries the reason so a delete stays distinguishable from an edit", async () => {
    await service.enqueueSync(repository, PRODUCT_ID, "deleted");

    expect(repository.outbox[0]?.payload["reason"]).toBe("deleted");
  });
});

describe("ProductSyncService.syncProduct — first mirror", () => {
  it("creates the product with its variants and stores every provider id", async () => {
    repository.seed(
      product({
        variants: [
          variant(),
          variant({ id: SECOND_VARIANT_ID, sku: "NX-BPC-5", displayName: "5 mg" }),
        ],
      }),
    );

    const result = await service.syncProduct(PRODUCT_ID);

    expect(result.productCreated).toBe(true);
    expect(result.variantsMirrored).toBe(2);
    expect(repository.linkedProducts.get(PRODUCT_ID)).toBe("prod_tagada_1");
    // Positional matching: our first variant gets their first variant's id.
    expect(repository.linkedVariants.get(VARIANT_ID)).toBe("var_tagada_1_0");
    expect(repository.linkedVariants.get(SECOND_VARIANT_ID)).toBe("var_tagada_1_1");
  });

  it("sends the configured store and integer minor units", async () => {
    repository.seed(product());

    await service.syncProduct(PRODUCT_ID);

    const params = tagada.productCreates[0]?.params;
    expect(params?.storeId).toBe(STORE_ID);
    expect(params?.variants[0]?.price).toBe(4999);
    expect(Number.isInteger(params?.variants[0]?.price)).toBe(true);
  });

  it("stamps our own variant id on the provider record", async () => {
    repository.seed(product());

    await service.syncProduct(PRODUCT_ID);

    expect(tagada.productCreates[0]?.params.variants[0]?.externalVariantId).toBe(
      VARIANT_ID,
    );
    expect(tagada.productCreates[0]?.params.variants[0]?.sku).toBe("NX-BPC-10");
  });

  it("mirrors an inactive variant too, flagged inactive", async () => {
    // Variants can ONLY be supplied at create time. Skipping an inactive one
    // would leave it permanently unmirrorable the day it is switched back on.
    repository.seed(product({ variants: [variant({ isActive: false })] }));

    await service.syncProduct(PRODUCT_ID);

    expect(tagada.productCreates[0]?.params.variants).toHaveLength(1);
    expect(tagada.productCreates[0]?.params.variants[0]?.active).toBe(false);
  });

  it("uses an idempotency key derived from our own id, and the same one on a retry", async () => {
    // A crash between the provider create and the local link would otherwise
    // mint a second provider product — one a customer could be charged against.
    repository.seed(product());

    await service.syncProduct(PRODUCT_ID);
    repository.linkedProducts.delete(PRODUCT_ID);
    await service.syncProduct(PRODUCT_ID);

    const first = tagada.productCreates[0]?.options?.idempotencyKey;
    expect(first).toMatch(/^nexum_/);
    expect(tagada.productCreates[1]?.options?.idempotencyKey).toBe(first);
  });

  it("is a no-op for a product that no longer exists", async () => {
    const result = await service.syncProduct(PRODUCT_ID);

    expect(result.skippedReason).toContain("no longer exists");
    expect(tagada.productCreates).toHaveLength(0);
  });

  it("skips a product with nothing mirrorable rather than creating an empty one", async () => {
    repository.seed(product({ variants: [variant({ deleted: true })] }));

    const result = await service.syncProduct(PRODUCT_ID);

    expect(result.skippedReason).toContain("no variants");
    expect(tagada.productCreates).toHaveLength(0);
  });

  it("throws when the provider returns a variant list it cannot line up — after linking the product", async () => {
    // Linking first is what stops a retry from creating a SECOND product. The
    // half-linked state is loud and resolvable; a duplicate product is silent
    // and can take a real payment.
    const truncating = new TruncatingTagadaGateway();
    service = new ProductSyncService(
      repository,
      truncating,
      { TAGADA_STORE_ID: STORE_ID },
      createLogger({ level: "silent", nodeEnv: "test", serviceName: "api" }),
    );
    repository.seed(
      product({ variants: [variant(), variant({ id: SECOND_VARIANT_ID })] }),
    );

    await expect(service.syncProduct(PRODUCT_ID)).rejects.toThrow(
      ProductMirrorIncompleteError,
    );
    expect(repository.linkedProducts.get(PRODUCT_ID)).toBe("prod_tagada_1");
    expect(repository.linkedVariants.size).toBe(0);
  });
});

describe("ProductSyncService.syncProduct — already mirrored", () => {
  it("updates the existing product instead of creating a second one", async () => {
    repository.seed(
      product({
        providerProductId: "prod_existing",
        variants: [variant({ providerVariantId: "var_existing" })],
      }),
    );
    seedRemote("prod_existing", [remoteVariant({ id: "var_existing" })]);

    const result = await service.syncProduct(PRODUCT_ID);

    expect(result.productCreated).toBe(false);
    expect(tagada.productCreates).toHaveLength(0);
    expect(tagada.productUpdates[0]?.id).toBe("prod_existing");
    // `name` is required by the SDK, so every update is a read-modify-write.
    expect(tagada.productUpdates[0]?.params.name).toBe("BPC-157");
    expect(tagada.productUpdates[0]?.params.active).toBe(true);
  });

  it("verifies a matching price without writing anything else", async () => {
    repository.seed(
      product({
        providerProductId: "prod_existing",
        variants: [variant({ providerVariantId: "var_existing" })],
      }),
    );
    seedRemote("prod_existing", [remoteVariant({ id: "var_existing", price: 4999 })]);

    const result = await service.syncProduct(PRODUCT_ID);

    expect(result.variantsVerified).toBe(1);
    expect(result.variantsUnverified).toBe(0);
  });

  it("THROWS on a provable price divergence rather than silently no-opping", async () => {
    // The SDK exposes no variant- or price-level mutation, so there is nothing
    // to do about this in code. Silence would mean charging 4999 for a variant
    // we price at 5499 — indefinitely, with nothing in any log.
    repository.seed(
      product({
        providerProductId: "prod_existing",
        variants: [
          variant({ providerVariantId: "var_existing", priceGross: toMinor(5499) }),
        ],
      }),
    );
    seedRemote("prod_existing", [remoteVariant({ id: "var_existing", price: 4999 })]);

    await expect(service.syncProduct(PRODUCT_ID)).rejects.toThrow(
      VariantRepriceUnsupportedError,
    );
  });

  it("THROWS when a sellable variant has no provider id at all", async () => {
    // Variants cannot be added to an existing provider product. This variant is
    // on sale locally and unbuyable at checkout; startCheckout refuses it.
    repository.seed(
      product({
        providerProductId: "prod_existing",
        variants: [variant({ providerVariantId: null })],
      }),
    );
    seedRemote("prod_existing", []);

    await expect(service.syncProduct(PRODUCT_ID)).rejects.toThrow(
      VariantMirrorUnsupportedError,
    );
  });

  it("tolerates an unmirrored variant that is not sellable", async () => {
    repository.seed(
      product({
        providerProductId: "prod_existing",
        variants: [variant({ providerVariantId: null, isActive: false })],
      }),
    );
    seedRemote("prod_existing", []);

    const result = await service.syncProduct(PRODUCT_ID);

    expect(result.skippedReason).toBeNull();
    expect(result.variantsVerified).toBe(0);
  });

  it("THROWS when a locally deactivated variant is still active at the provider", async () => {
    repository.seed(
      product({
        providerProductId: "prod_existing",
        variants: [variant({ providerVariantId: "var_existing", isActive: false })],
      }),
    );
    seedRemote("prod_existing", [
      remoteVariant({ id: "var_existing", active: true }),
    ]);

    await expect(service.syncProduct(PRODUCT_ID)).rejects.toThrow(
      VariantDeactivationUnsupportedError,
    );
  });

  it("THROWS when a locally DELETED variant is still active at the provider", async () => {
    // A deleted variant that is still live at the provider is exactly as
    // sellable as a deactivated one — folding the two together is deliberate.
    repository.seed(
      product({
        providerProductId: "prod_existing",
        variants: [variant({ providerVariantId: "var_existing", deleted: true })],
      }),
    );
    seedRemote("prod_existing", [remoteVariant({ id: "var_existing", active: true })]);

    await expect(service.syncProduct(PRODUCT_ID)).rejects.toThrow(
      VariantDeactivationUnsupportedError,
    );
  });

  it("ignores the price of a variant withdrawn on both sides", async () => {
    // A stale price on something that cannot be bought is not worth
    // dead-lettering a catalog edit over.
    repository.seed(
      product({
        providerProductId: "prod_existing",
        variants: [
          variant({
            providerVariantId: "var_existing",
            isActive: false,
            priceGross: toMinor(9999),
          }),
        ],
      }),
    );
    seedRemote("prod_existing", [
      remoteVariant({ id: "var_existing", active: false, price: 4999 }),
    ]);

    const result = await service.syncProduct(PRODUCT_ID);

    expect(result.skippedReason).toBeNull();
    expect(result.variantsVerified).toBe(0);
    expect(result.variantsUnverified).toBe(0);
  });

  it("counts a variant the provider did not report as unverified, and does NOT throw", async () => {
    // `Product.variants` is optional on the SDK's retrieve shape. Throwing on an
    // absent read would dead-letter every ordinary catalog edit — a divergence
    // we cannot rule out is not a divergence we have proven.
    repository.seed(
      product({
        providerProductId: "prod_existing",
        variants: [variant({ providerVariantId: "var_existing" })],
      }),
    );
    seedRemote("prod_existing", []);

    const result = await service.syncProduct(PRODUCT_ID);

    expect(result.variantsUnverified).toBe(1);
    expect(result.variantsVerified).toBe(0);
  });

  it("counts a priceless provider variant as unverified rather than as a match", async () => {
    repository.seed(
      product({
        providerProductId: "prod_existing",
        variants: [variant({ providerVariantId: "var_existing" })],
      }),
    );
    seedRemote("prod_existing", [remoteVariant({ id: "var_existing", price: null })]);

    const result = await service.syncProduct(PRODUCT_ID);

    expect(result.variantsUnverified).toBe(1);
    expect(result.variantsVerified).toBe(0);
  });

  it("deactivates the provider product when it is no longer purchasable", async () => {
    repository.seed(
      product({
        providerProductId: "prod_existing",
        isPurchasable: false,
        variants: [variant({ providerVariantId: "var_existing" })],
      }),
    );
    seedRemote("prod_existing", [
      remoteVariant({ id: "var_existing", active: false }),
    ]);

    await service.syncProduct(PRODUCT_ID);

    expect(tagada.productUpdates[0]?.params.active).toBe(false);
  });

  it("clears the provider description when ours is empty", async () => {
    // `null` CLEARS it; omitting the field would leave a stale paragraph behind.
    repository.seed(
      product({
        providerProductId: "prod_existing",
        description: "",
        variants: [variant({ providerVariantId: "var_existing" })],
      }),
    );
    seedRemote("prod_existing", [remoteVariant({ id: "var_existing" })]);

    await service.syncProduct(PRODUCT_ID);

    expect(tagada.productUpdates[0]?.params.description).toBeNull();
  });

  it("is idempotent: a second run changes nothing and creates nothing", async () => {
    repository.seed(
      product({
        providerProductId: "prod_existing",
        variants: [variant({ providerVariantId: "var_existing" })],
      }),
    );
    seedRemote("prod_existing", [remoteVariant({ id: "var_existing" })]);

    const first = await service.syncProduct(PRODUCT_ID);
    const second = await service.syncProduct(PRODUCT_ID);

    expect(second).toEqual(first);
    expect(tagada.productCreates).toHaveLength(0);
  });
});

describe("ProductSyncService.archiveProduct", () => {
  it("deactivates rather than deletes", async () => {
    // Past orders reference the product forever, and the SDK exposes no delete.
    repository.seed(
      product({
        providerProductId: "prod_existing",
        deleted: true,
        isPurchasable: false,
        variants: [variant({ providerVariantId: "var_existing" })],
      }),
    );

    const result = await service.archiveProduct(PRODUCT_ID);

    expect(result.skippedReason).toBeNull();
    expect(tagada.productUpdates[0]?.id).toBe("prod_existing");
    expect(tagada.productUpdates[0]?.params.active).toBe(false);
    expect(tagada.productUpdates[0]?.params.name).toBe("BPC-157");
  });

  it("does nothing for a product that was never mirrored", async () => {
    repository.seed(product({ providerProductId: null }));

    const result = await service.archiveProduct(PRODUCT_ID);

    expect(result.skippedReason).toContain("never mirrored");
    expect(tagada.productUpdates).toHaveLength(0);
  });
});
