import { Inject, Injectable } from "@nestjs/common";
import type { Logger } from "@nexum/observability";
import { createHash } from "node:crypto";
import type Stripe from "stripe";

import { LOGGER } from "../observability/logger.module";
import {
  PAYMENTS_REPOSITORY,
  type CatalogProductSnapshot,
  type CatalogVariantSnapshot,
  type PaymentsRepository,
  type PaymentsWriter,
} from "./repository/payments.repository";
import { STRIPE_GATEWAY, type StripeGateway } from "./stripe/stripe.gateway";

/** Outbox topic the worker consumes to run `syncProduct`. */
export const STRIPE_SYNC_TOPIC = "stripe-sync";

export interface ProductSyncResult {
  readonly productId: string;
  readonly stripeProductId: string | null;
  readonly productCreated: boolean;
  readonly pricesCreated: number;
  readonly pricesArchived: number;
  readonly skippedReason: string | null;
}

/**
 * Mirrors our catalog into Stripe.
 *
 * SYNC DIRECTION IS ONE-WAY BY DESIGN (spec §9). Our database is the source of
 * truth; Stripe is a downstream replica. Inbound `product.updated` /
 * `price.updated` events are drift DETECTION only and are handled in
 * StripeWebhookService — they never write back here. Two-way authority would
 * create a feedback loop in which each side's write triggers the other's.
 *
 * NOTHING IN THIS CLASS RUNS IN A REQUEST HANDLER. A catalog write commits its
 * row and an outbox row in one transaction (`enqueueSync`), and the worker calls
 * `syncProduct` afterwards with backoff and a DLQ behind it. An inline fetch to
 * Stripe from the request path would lose the sync entirely whenever Stripe is
 * degraded — which is exactly the case "kept in sync automatically" has to
 * survive.
 */
@Injectable()
export class ProductSyncService {
  constructor(
    @Inject(PAYMENTS_REPOSITORY) private readonly repository: PaymentsRepository,
    @Inject(STRIPE_GATEWAY) private readonly stripe: StripeGateway,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /**
   * Queue a product for mirroring.
   *
   * Takes the transaction so the outbox row commits atomically with the catalog
   * change that caused it. Called by the catalog module — see followUps.
   */
  async enqueueSync(
    tx: PaymentsWriter,
    productId: string,
    reason: "created" | "updated" | "deleted",
  ): Promise<void> {
    await tx.enqueue(STRIPE_SYNC_TOPIC, {
      action: "sync-product",
      productId,
      reason,
      queuedAt: new Date().toISOString(),
    });
  }

  /**
   * Bring Stripe in line with our catalog for one product.
   *
   * Idempotent: safe to run repeatedly, which the worker's retry policy relies
   * on. Re-running when nothing changed performs no writes on the Stripe side
   * beyond an object update with identical values.
   */
  async syncProduct(productId: string): Promise<ProductSyncResult> {
    const product = await this.repository.findCatalogProduct(productId);

    if (product === null) {
      // Hard-deleted before the job ran. Nothing to mirror; not an error.
      return {
        productId,
        stripeProductId: null,
        productCreated: false,
        pricesCreated: 0,
        pricesArchived: 0,
        skippedReason: "Product no longer exists",
      };
    }

    const { stripeProductId, created } = await this.ensureStripeProduct(product);

    let pricesCreated = 0;
    let pricesArchived = 0;

    for (const variant of product.variants) {
      const outcome = await this.syncVariant(product, variant, stripeProductId);
      pricesCreated += outcome.created ? 1 : 0;
      pricesArchived += outcome.archived ? 1 : 0;
    }

    this.logger.info(
      { productId, stripeProductId, pricesCreated, pricesArchived },
      "Product mirrored to Stripe",
    );

    return {
      productId,
      stripeProductId,
      productCreated: created,
      pricesCreated,
      pricesArchived,
      skippedReason: null,
    };
  }

  /**
   * A product that is deleted or archived locally is ARCHIVED in Stripe, never
   * deleted. Orders and invoices reference it forever, and Stripe refuses to
   * delete a product that has prices attached to past payments anyway.
   */
  async archiveProduct(productId: string): Promise<ProductSyncResult> {
    const product = await this.repository.findCatalogProduct(productId);

    if (product === null || product.stripeProductId === null) {
      return {
        productId,
        stripeProductId: null,
        productCreated: false,
        pricesCreated: 0,
        pricesArchived: 0,
        skippedReason: "Product was never mirrored to Stripe",
      };
    }

    let pricesArchived = 0;
    for (const variant of product.variants) {
      if (variant.stripePriceId !== null) {
        await this.stripe.archivePrice(variant.stripePriceId);
        pricesArchived += 1;
      }
    }

    await this.stripe.updateProduct(product.stripeProductId, { active: false });

    return {
      productId,
      stripeProductId: product.stripeProductId,
      productCreated: false,
      pricesCreated: 0,
      pricesArchived,
      skippedReason: null,
    };
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  private async ensureStripeProduct(
    product: CatalogProductSnapshot,
  ): Promise<{ stripeProductId: string; created: boolean }> {
    const description = product.description;

    if (product.stripeProductId !== null) {
      await this.stripe.updateProduct(product.stripeProductId, {
        name: product.name,
        active: product.isPurchasable,
        metadata: { productId: product.id, slug: product.slug },
        // Stripe rejects an empty-string description, so omit rather than blank.
        ...(description === null || description.length === 0 ? {} : { description }),
      });

      return { stripeProductId: product.stripeProductId, created: false };
    }

    const created = await this.stripe.createProduct(
      {
        name: product.name,
        active: product.isPurchasable,
        metadata: { productId: product.id, slug: product.slug },
        ...(description === null || description.length === 0 ? {} : { description }),
      },
      {
        // Derived from OUR product id, so a retry after a crash between the
        // Stripe create and the local link returns the SAME Stripe product
        // instead of creating a duplicate.
        idempotencyKey: this.idempotencyKey("product", product.id),
      },
    );

    await this.repository.linkStripeProduct(product.id, created.id);

    return { stripeProductId: created.id, created: true };
  }

  /**
   * Reconcile one variant's price.
   *
   * STRIPE PRICES ARE IMMUTABLE. A price change creates a NEW Price and archives
   * the old one; the old one must survive because past payments reference it.
   * There is deliberately no update path — attempting one silently changes
   * nothing.
   */
  private async syncVariant(
    product: CatalogProductSnapshot,
    variant: CatalogVariantSnapshot,
    stripeProductId: string,
  ): Promise<{ created: boolean; archived: boolean }> {
    const sellable = product.isPurchasable && variant.isActive && !variant.deleted;

    if (!sellable) {
      if (variant.stripePriceId !== null) {
        await this.stripe.archivePrice(variant.stripePriceId);
        return { created: false, archived: true };
      }
      return { created: false, archived: false };
    }

    if (variant.stripePriceId !== null) {
      const existing = await this.stripe.retrievePrice(variant.stripePriceId);

      if (this.priceMatches(existing, variant)) {
        return { created: false, archived: false };
      }

      // Changed: new Price first, then archive the old one. In that order a
      // crash between the two leaves a sellable price rather than none.
      await this.createPrice(variant, stripeProductId);
      await this.stripe.archivePrice(variant.stripePriceId);

      return { created: true, archived: true };
    }

    await this.createPrice(variant, stripeProductId);
    return { created: true, archived: false };
  }

  private async createPrice(
    variant: CatalogVariantSnapshot,
    stripeProductId: string,
  ): Promise<Stripe.Price> {
    const price = await this.stripe.createPrice(
      {
        product: stripeProductId,
        currency: variant.currency.toLowerCase(),
        unit_amount: variant.priceGross,
        nickname: variant.sku,
        // Our stored prices are VAT-INCLUSIVE, which Stripe must be told
        // explicitly or it will treat them as net and add tax on top.
        tax_behavior: "inclusive",
        metadata: { variantId: variant.id, sku: variant.sku },
      },
      {
        idempotencyKey: this.idempotencyKey(
          "price",
          variant.id,
          String(variant.priceGross),
          variant.currency,
        ),
      },
    );

    await this.repository.linkStripePrice(variant.id, price.id);

    return price;
  }

  /** Does the live Stripe Price still describe this variant? */
  private priceMatches(price: Stripe.Price, variant: CatalogVariantSnapshot): boolean {
    return (
      price.active &&
      price.unit_amount === variant.priceGross &&
      price.currency === variant.currency.toLowerCase()
    );
  }

  private idempotencyKey(purpose: string, ...parts: readonly string[]): string {
    const material = [purpose, ...parts].join(":");
    return `nexum_${createHash("sha256").update(material).digest("hex").slice(0, 48)}`;
  }
}
