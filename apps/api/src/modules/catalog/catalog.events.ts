import { z } from "zod";
import { idSchema } from "@nexum/contracts";

/**
 * Catalog domain events, published to the transactional outbox.
 *
 * WHY AN OUTBOX ROW AND NOT A GATEWAY CALL (spec §9): the payments module owns
 * the TagadaPay catalog mirror. This module never calls it. The event row and
 * the catalog write commit in ONE Prisma transaction, so there is no window in
 * which the product changed but the sync intent was lost. An inline
 * `await tagada.products.…` in the request handler would drop the sync every
 * time the gateway is degraded — exactly the failure "kept in sync
 * automatically" has to survive — and would additionally roll back the product
 * write on a gateway timeout, which is backwards: our database is the source of
 * truth, TagadaPay is the replica.
 *
 * Delivery is therefore at-least-once and consumers MUST be idempotent.
 */
export const CATALOG_TOPICS = {
  productCreated: "catalog.product.created",
  productUpdated: "catalog.product.updated",
  productPublished: "catalog.product.published",
  productUnpublished: "catalog.product.unpublished",
  productArchived: "catalog.product.archived",
  productRestored: "catalog.product.restored",
  variantCreated: "catalog.variant.created",
  variantUpdated: "catalog.variant.updated",
  /**
   * Distinct from variantUpdated, and the distinction survived the move off
   * Stripe for a STRONGER reason than it had there. Under Stripe a Price was
   * immutable and had to be re-created; TagadaPay's Products resource exposes
   * no variant- or price-level mutation at all, so a price delta on a mirrored
   * variant currently has NO gateway path (contract §12 S4) and the sync
   * consumer raises `VariantRepriceUnsupportedError` rather than no-op into a
   * mispriced charge. Keeping this topic separate is what lets it do so.
   */
  variantPriceChanged: "catalog.variant.price_changed",
  variantDeactivated: "catalog.variant.deactivated",
  inventoryAdjusted: "catalog.inventory.adjusted",
} as const;

export type CatalogTopic = (typeof CATALOG_TOPICS)[keyof typeof CATALOG_TOPICS];

/**
 * Event payloads are IDENTIFIERS PLUS THE CHANGED FACTS, never a full entity
 * snapshot. A snapshot in a queue is stale the moment it is enqueued, and a
 * consumer that trusts it will happily push last week's price to the gateway
 * after a retry. Consumers re-read the current row by id; the payload only tells them
 * what to look at and why.
 */
export const productEventPayloadSchema = z
  .object({
    productId: idSchema,
    slug: z.string(),
    actorId: idSchema.nullable(),
  })
  .strict();

export type ProductEventPayload = z.infer<typeof productEventPayloadSchema>;

export const variantEventPayloadSchema = z
  .object({
    productId: idSchema,
    variantId: idSchema,
    sku: z.string(),
    actorId: idSchema.nullable(),
  })
  .strict();

export type VariantEventPayload = z.infer<typeof variantEventPayloadSchema>;

/**
 * A price change carries the OLD and NEW gross so the sync consumer can decide
 * whether the mirrored variant has actually diverged without a second round
 * trip, and so an out-of-order replay is detectable rather than silently applied.
 */
export const priceChangedPayloadSchema = variantEventPayloadSchema
  .extend({
    currency: z.string(),
    previousPriceGross: z.number().int(),
    priceGross: z.number().int(),
  })
  .strict();

export type PriceChangedPayload = z.infer<typeof priceChangedPayloadSchema>;

export const inventoryEventPayloadSchema = z
  .object({
    variantId: idSchema,
    onHand: z.number().int(),
    available: z.number().int(),
    lowStock: z.boolean(),
    actorId: idSchema.nullable(),
  })
  .strict();

export type InventoryEventPayload = z.infer<typeof inventoryEventPayloadSchema>;
