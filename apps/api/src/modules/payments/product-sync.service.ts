import { Inject, Injectable, InternalServerErrorException } from "@nestjs/common";
import type { ServerEnv } from "@nexum/config";
import type { Logger } from "@nexum/observability";
import type {
  ProductCreateParams,
  ProductVariant as TagadaProductVariant,
} from "@tagadapay/node-sdk";
import { createHash } from "node:crypto";

import { SERVER_CONFIG } from "../config/config.module";
import { LOGGER } from "../observability/logger.module";
import {
  PAYMENTS_REPOSITORY,
  type CatalogProductSnapshot,
  type CatalogVariantSnapshot,
  type PaymentsRepository,
  type PaymentsWriter,
} from "./repository/payments.repository";
import { TAGADA_GATEWAY, type TagadaGateway } from "./tagada/tagada.gateway";

/**
 * Outbox topic for a direct "re-mirror this product" request.
 *
 * The value is PERSISTED into `outbox_message.topic`, so renaming it strands
 * every unprocessed row written under the old name. It changed once, from
 * `"stripe-sync"`, as part of the TagadaPay migration — which is why the
 * migration commit resets the database rather than pretending the old rows are
 * still routable.
 */
export const PROVIDER_SYNC_TOPIC = "provider-sync";

/**
 * The persistence slice this service needs.
 *
 * `Pick` of the real repository port rather than a hand-rolled interface: it is
 * checked against the thing Nest actually injects, so a rename on
 * `PaymentsRepository` breaks this file at compile time instead of at the first
 * mirror. The narrowness is what lets the tests drive it with a small honest
 * double instead of a full repository fake.
 */
export type CatalogMirrorRepository = Pick<
  PaymentsRepository,
  "findCatalogProduct" | "linkProviderProduct" | "linkProviderVariant"
>;

/** The write surface `enqueueSync` needs — any transaction will do. */
export type CatalogSyncEnqueuer = Pick<PaymentsWriter, "enqueue">;

export interface ProductSyncResult {
  readonly productId: string;
  readonly providerProductId: string | null;
  readonly productCreated: boolean;
  /** Variants whose provider id was learned and stored by THIS run. */
  readonly variantsMirrored: number;
  /** Mirrored variants TagadaPay described back to us, and which still match. */
  readonly variantsVerified: number;
  /**
   * Mirrored variants TagadaPay did not describe back to us, so nothing about
   * them was proven either way. `Product.variants` is optional on the SDK's own
   * retrieve shape, so this is an expected, not exceptional, outcome.
   */
  readonly variantsUnverified: number;
  readonly skippedReason: string | null;
}

// ---------------------------------------------------------------------------
// Mirror failures
//
// These live here rather than in `payments.errors.ts` because they are not
// payment failures — they are the catalog mirror refusing to leave a variant in
// a state where it would be sold at the wrong price or sold when it should not
// be sold at all. They extend an HTTP exception because `syncProduct` is also
// reachable from the admin re-sync route, where a typed envelope is useful; the
// outbox path only cares that they are thrown.
//
// ALL THREE ARE LOUD ON PURPOSE. The mirror is load-bearing: TagadaPay prices
// the checkout from ITS catalog (`CheckoutInitParams` has no amount field of
// any kind), so a variant whose mirror is wrong is a variant that charges the
// wrong amount. A silent no-op here would be a mispriced charge; a thrown error
// is eight retries and then a DLQ row at /admin/jobs with a human looking at it.
// ---------------------------------------------------------------------------

/**
 * `products.create` returned a variant list we cannot line up with what we sent.
 *
 * Thrown AFTER the product id has been stored, deliberately — see
 * `mirrorNewProduct` for why a half-linked product beats a duplicate one.
 */
export class ProductMirrorIncompleteError extends InternalServerErrorException {
  constructor(
    readonly productId: string,
    readonly sent: number,
    readonly received: number,
  ) {
    super({
      code: "PRODUCT_MIRROR_INCOMPLETE",
      message:
        `TagadaPay returned ${received} variants for product ${productId} but ${sent} were sent; ` +
        `refusing to guess which of our variants each provider id belongs to`,
    });
  }
}

/**
 * A sellable variant exists locally on an already-mirrored product, and there is
 * no way to add it.
 *
 * The SDK's `Products` resource is `list` / `create` / `update` / `retrieve`
 * only: variants can be supplied at CREATE time and never afterwards, and
 * `ProductUpdateParams` has no `variants` field. So this is not a bug to fix in
 * this file — it is the integration's known gap (contract §12 S4) reaching a
 * customer-visible surface, and `PaymentsService.startCheckout` will refuse to
 * sell this variant until an operator resolves it.
 */
export class VariantMirrorUnsupportedError extends InternalServerErrorException {
  constructor(
    readonly productId: string,
    readonly variantId: string,
    readonly sku: string,
  ) {
    super({
      code: "VARIANT_MIRROR_UNSUPPORTED",
      message:
        `Variant ${sku} (${variantId}) of product ${productId} is sellable but has no TagadaPay variant, ` +
        `and the SDK exposes no way to add a variant to an existing product. It cannot be purchased until it is mirrored.`,
    });
  }
}

/**
 * Our price and TagadaPay's price for the same variant disagree, and the SDK
 * offers no way to change theirs.
 *
 * NOTE THE UNIT ASSUMPTION THIS ALSO TESTS. The CRM plane types every money
 * field as a bare `number` and documents no unit (the processing plane names
 * its `amountMinor`). We send, store and compare INTEGER MINOR UNITS. If that
 * guess is wrong, this error fires on the very first mirrored product rather
 * than a hundredth of the intended price being charged — the same "loud on
 * transaction one" failure direction the webhook amount check is built around.
 */
export class VariantRepriceUnsupportedError extends InternalServerErrorException {
  constructor(
    readonly variantId: string,
    readonly providerVariantId: string,
    readonly ours: number,
    readonly theirs: number,
  ) {
    super({
      code: "VARIANT_REPRICE_UNSUPPORTED",
      message:
        `Variant ${variantId} is priced ${ours} locally but ${theirs} on TagadaPay variant ${providerVariantId}, ` +
        `and the SDK exposes no variant- or price-level update. Customers would be charged ${theirs}.`,
    });
  }
}

/**
 * A variant is switched off locally but TagadaPay still reports it active.
 *
 * Same root cause as the reprice case, different consequence: this one sells a
 * discontinued or non-compliant variant rather than selling at the wrong price.
 * Only raised when the provider PROVES the variant is still active — an
 * unverifiable variant is counted and warned about, never guessed at.
 */
export class VariantDeactivationUnsupportedError extends InternalServerErrorException {
  constructor(
    readonly variantId: string,
    readonly providerVariantId: string,
  ) {
    super({
      code: "VARIANT_DEACTIVATION_UNSUPPORTED",
      message:
        `Variant ${variantId} is not sellable locally but TagadaPay variant ${providerVariantId} is still active, ` +
        `and the SDK exposes no variant-level update. It must be deactivated in the TagadaPay dashboard.`,
    });
  }
}

/**
 * Mirrors our catalog into TagadaPay.
 *
 * SYNC DIRECTION IS ONE-WAY BY DESIGN. Our database is the source of truth;
 * TagadaPay is a downstream replica. Nothing inbound ever writes back through
 * here — two-way authority creates a feedback loop in which each side's write
 * triggers the other's.
 *
 * THE MIRROR IS LOAD-BEARING, NOT AN OPTIMISATION. TagadaPay checkout items are
 * `{ variantId, quantity }` and nothing else: there is no amount, price or
 * total field on `CheckoutInitParams`, so the provider prices the order from
 * ITS catalog. A variant that has not been mirrored cannot be purchased at all,
 * and a variant that has been mirrored at the wrong price is charged at the
 * wrong price. That is why every unresolvable divergence below throws.
 *
 * NOTHING IN THIS CLASS RUNS IN A REQUEST HANDLER. A catalog write commits its
 * row and an outbox row in one transaction (`enqueueSync`, or the catalog
 * module's own domain events), and the outbox worker calls `syncProduct`
 * afterwards with backoff and a DLQ behind it. An inline call to TagadaPay from
 * the request path would lose the sync entirely whenever TagadaPay is degraded
 * — exactly the case "kept in sync automatically" has to survive.
 */
@Injectable()
export class ProductSyncService {
  constructor(
    @Inject(PAYMENTS_REPOSITORY) private readonly repository: CatalogMirrorRepository,
    @Inject(TAGADA_GATEWAY) private readonly tagada: TagadaGateway,
    @Inject(SERVER_CONFIG) private readonly config: Pick<ServerEnv, "TAGADA_STORE_ID">,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /**
   * Queue a product for mirroring.
   *
   * Takes the transaction so the outbox row commits atomically with the catalog
   * change that caused it.
   */
  async enqueueSync(
    tx: CatalogSyncEnqueuer,
    productId: string,
    reason: "created" | "updated" | "deleted",
  ): Promise<void> {
    await tx.enqueue(PROVIDER_SYNC_TOPIC, {
      action: "sync-product",
      productId,
      reason,
      queuedAt: new Date().toISOString(),
    });
  }

  /**
   * Bring TagadaPay in line with our catalog for one product.
   *
   * SAFELY RETRYABLE, which the outbox's at-least-once delivery depends on:
   *
   *  - the product id is read from the live row, never from the job payload, so
   *    a retried job can never push a stale price;
   *  - the create call carries an idempotency key derived from OUR product id,
   *    so a crash between the provider create and the local link returns the
   *    same provider product instead of minting a second one;
   *  - the already-mirrored path performs one product update with identical
   *    values and a set of read-only comparisons, so re-running it changes
   *    nothing.
   */
  async syncProduct(productId: string): Promise<ProductSyncResult> {
    const product = await this.repository.findCatalogProduct(productId);

    if (product === null) {
      // Hard-deleted before the job ran. Nothing to mirror; not an error.
      return this.skipped(productId, null, "Product no longer exists");
    }

    if (product.providerProductId === null) {
      return this.mirrorNewProduct(product);
    }

    return this.reconcileMirroredProduct(product, product.providerProductId);
  }

  /**
   * A product that is deleted or archived locally is DEACTIVATED at TagadaPay,
   * never deleted: orders reference it forever, and the SDK exposes no delete
   * at all.
   *
   * Deactivating the PRODUCT is the only lever available — there is no
   * variant-level mutation — so this is also the only way to withdraw a
   * variant from sale in bulk.
   */
  async archiveProduct(productId: string): Promise<ProductSyncResult> {
    const product = await this.repository.findCatalogProduct(productId);

    if (product === null || product.providerProductId === null) {
      return this.skipped(productId, null, "Product was never mirrored to TagadaPay");
    }

    await this.tagada.updateProduct(product.providerProductId, {
      // `name` is REQUIRED by `ProductUpdateParams`, so every update is a
      // read-modify-write; omitting it is a compile error, not a silent no-op.
      name: product.name,
      description: this.descriptionOf(product),
      active: false,
    });

    this.logger.info(
      { productId, providerProductId: product.providerProductId },
      "Product deactivated at TagadaPay",
    );

    return {
      productId,
      providerProductId: product.providerProductId,
      productCreated: false,
      variantsMirrored: 0,
      variantsVerified: 0,
      variantsUnverified: 0,
      skippedReason: null,
    };
  }

  // -------------------------------------------------------------------------
  // First mirror
  // -------------------------------------------------------------------------

  /**
   * Create the provider product and every variant in ONE call.
   *
   * It has to be one call: `products.create` is the only place variants can be
   * supplied. Every non-deleted variant is sent, including inactive ones — an
   * inactive variant that is later switched back on has no other route to a
   * provider id, and `VariantMirrorUnsupportedError` would be the alternative.
   */
  private async mirrorNewProduct(
    product: CatalogProductSnapshot,
  ): Promise<ProductSyncResult> {
    const mirrorable = product.variants.filter((variant) => !variant.deleted);

    if (mirrorable.length === 0) {
      // A product with no variants is unbuyable by construction, and a provider
      // product with an empty variant list is not obviously legal. Skip.
      return this.skipped(product.id, null, "Product has no variants to mirror");
    }

    const params: ProductCreateParams = {
      storeId: this.config.TAGADA_STORE_ID,
      name: product.name,
      active: product.isPurchasable,
      variants: mirrorable.map((variant, index) =>
        this.toProviderVariant(variant, index),
      ),
    };

    const description = this.descriptionOf(product);
    const created = await this.tagada.createProduct(
      description === null ? params : { ...params, description },
      {
        // Derived from OUR product id ALONE. Not from a payload fingerprint:
        // a fingerprint would mint a second provider product whenever the
        // variant set changed between a failed attempt and its retry, and a
        // duplicate product in the payment provider's catalog is far worse
        // than a replayed rejection — a customer can be charged against the
        // orphan.
        idempotencyKey: this.idempotencyKey("product", product.id),
      },
    );

    // LINKED BEFORE THE VARIANTS ARE VALIDATED, on purpose. If the variant list
    // comes back unusable we throw below, and a retry must find this product
    // already mirrored rather than calling `create` again. A half-linked
    // product surfaces as a loud, resolvable error; a duplicate product is a
    // silent second catalog entry that can take a real payment.
    await this.repository.linkProviderProduct(product.id, created.id);

    if (created.variants.length !== mirrorable.length) {
      throw new ProductMirrorIncompleteError(
        product.id,
        mirrorable.length,
        created.variants.length,
      );
    }

    let variantsMirrored = 0;

    for (const [index, variant] of mirrorable.entries()) {
      const providerVariant = created.variants[index];

      // POSITIONAL MATCHING, and the length check above is what makes it safe.
      // The response carries `name`, but names are ours to choose and need not
      // be unique across a product's variants, so matching on them would be
      // less reliable rather than more.
      if (providerVariant === undefined || providerVariant.id.length === 0) {
        throw new ProductMirrorIncompleteError(
          product.id,
          mirrorable.length,
          created.variants.length,
        );
      }

      await this.repository.linkProviderVariant(variant.id, providerVariant.id);
      variantsMirrored += 1;
    }

    this.logger.info(
      { productId: product.id, providerProductId: created.id, variantsMirrored },
      "Product mirrored to TagadaPay",
    );

    return {
      productId: product.id,
      providerProductId: created.id,
      productCreated: true,
      variantsMirrored,
      variantsVerified: 0,
      variantsUnverified: 0,
      skippedReason: null,
    };
  }

  /**
   * Our variant, as TagadaPay's `ProductVariant`.
   *
   * `sku`, `grams`, `price`, `compareAtPrice`, `active`, `default`, `name` and
   * `prices` are all REQUIRED by the SDK (nullable, but not optional), so every
   * one of them is supplied explicitly.
   *
   * `prices: []` IS NOT A PLACEHOLDER TO FILL IN LATER. `ProductPrice` requires
   * `billingTiming: string`, and neither the SDK types nor its README document
   * that field's vocabulary — a guessed value is a fabricated value. The
   * README's own working example passes `price` with no `prices` array at all,
   * so an empty array is the typed equivalent of what TagadaPay documents. The
   * consequence is that the currency comes from the store and the checkout
   * session (`TagadaCheckoutSessionParams.currency`) rather than from
   * `currencyOptions`; populating `prices` is the change to make if the store
   * ever sells in more than one currency.
   */
  private toProviderVariant(
    variant: CatalogVariantSnapshot,
    index: number,
  ): TagadaProductVariant {
    return {
      name: variant.displayName ?? variant.sku,
      sku: variant.sku,
      // Not in the catalog snapshot. Null rather than a guessed weight: a wrong
      // weight is a wrong shipping quote.
      grams: null,
      active: variant.isActive,
      default: index === 0,
      // INTEGER MINOR UNITS, like everything else that touches money here.
      price: variant.priceGross,
      compareAtPrice: null,
      prices: [],
      // Our own id, stamped on their record. It costs nothing and gives a
      // reverse lookup that does not depend on our columns being intact.
      externalVariantId: variant.id,
    };
  }

  // -------------------------------------------------------------------------
  // Reconciliation of an already-mirrored product
  // -------------------------------------------------------------------------

  /**
   * Update what CAN be updated, and prove the rest still matches.
   *
   * The provider's product-level fields are mutable, so those are simply
   * written. Variants are not mutable at all, so this walks them and throws on
   * any divergence it can PROVE — never on one it merely cannot rule out. That
   * asymmetry is the whole design: throwing on the unprovable would dead-letter
   * every ordinary catalog edit, since `Product.variants` is optional on the
   * SDK's retrieve shape and may simply not come back.
   */
  private async reconcileMirroredProduct(
    product: CatalogProductSnapshot,
    providerProductId: string,
  ): Promise<ProductSyncResult> {
    await this.tagada.updateProduct(providerProductId, {
      name: product.name,
      description: this.descriptionOf(product),
      active: product.isPurchasable,
    });

    const remote = await this.tagada.retrieveProduct(providerProductId);
    const remoteVariants = new Map<string, TagadaProductVariant>();

    for (const candidate of remote.variants ?? []) {
      if (typeof candidate.id === "string" && candidate.id.length > 0) {
        remoteVariants.set(candidate.id, candidate);
      }
    }

    let variantsVerified = 0;
    let variantsUnverified = 0;

    for (const variant of product.variants) {
      // `deleted` is folded in here rather than skipped earlier: a deleted
      // variant that is still live at the provider is exactly as sellable as a
      // deactivated one, and just as unrepairable through the SDK.
      const sellable = product.isPurchasable && variant.isActive && !variant.deleted;

      if (variant.providerVariantId === null) {
        if (sellable) {
          throw new VariantMirrorUnsupportedError(product.id, variant.id, variant.sku);
        }
        // Not sellable and not mirrored: nothing is at risk either way.
        continue;
      }

      const providerVariant = remoteVariants.get(variant.providerVariantId);

      if (providerVariant === undefined) {
        variantsUnverified += 1;
        continue;
      }

      if (!sellable) {
        if (providerVariant.active) {
          throw new VariantDeactivationUnsupportedError(
            variant.id,
            variant.providerVariantId,
          );
        }
        // Withdrawn on both sides. Its price is no longer anybody's problem, so
        // it is deliberately NOT compared — a stale price on something that
        // cannot be bought is not a divergence worth dead-lettering over.
        continue;
      }

      if (providerVariant.price === null) {
        // Present but priceless: the one fact we needed is the one it omitted.
        variantsUnverified += 1;
        continue;
      }

      if (providerVariant.price !== variant.priceGross) {
        throw new VariantRepriceUnsupportedError(
          variant.id,
          variant.providerVariantId,
          variant.priceGross,
          providerVariant.price,
        );
      }

      variantsVerified += 1;
    }

    if (variantsUnverified > 0) {
      this.logger.warn(
        { productId: product.id, providerProductId, variantsUnverified },
        "TagadaPay did not report a price for every mirrored variant; the mirror could not be fully verified",
      );
    }

    return {
      productId: product.id,
      providerProductId,
      productCreated: false,
      variantsMirrored: 0,
      variantsVerified,
      variantsUnverified,
      skippedReason: null,
    };
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  /**
   * `description` is `string | null` on `ProductUpdateParams`, so an empty
   * local description is sent as an explicit `null` — it CLEARS the provider's
   * copy rather than leaving a stale paragraph behind, which omitting it would.
   */
  private descriptionOf(product: CatalogProductSnapshot): string | null {
    const description = product.description;
    return description === null || description.length === 0 ? null : description;
  }

  private skipped(
    productId: string,
    providerProductId: string | null,
    reason: string,
  ): ProductSyncResult {
    return {
      productId,
      providerProductId,
      productCreated: false,
      variantsMirrored: 0,
      variantsVerified: 0,
      variantsUnverified: 0,
      skippedReason: reason,
    };
  }

  private idempotencyKey(purpose: string, ...parts: readonly string[]): string {
    const material = [purpose, ...parts].join(":");
    return `nexum_${createHash("sha256").update(material).digest("hex").slice(0, 48)}`;
  }
}
