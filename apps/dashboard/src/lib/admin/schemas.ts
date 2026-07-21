import { z } from "zod";
import {
  adminCustomerSchema,
  createVariantSchema,
  idSchema,
  isoDateTimeSchema,
  localeSchema,
  nonNegativeMinorSchema,
  orderSchema,
  orderSummarySchema,
  paginatedSchema,
  productSchema,
  productTranslationSchema,
  refundSchema,
  slugSchema,
} from "@nexum/contracts";

/**
 * Response and request schemas for the admin surface.
 *
 * Everything the API RETURNS is parsed against a schema before a component sees
 * it. The API is a separately-deployable service, so its output is external
 * input to this app — the same rule that governs a provider webhook governs it.
 *
 * WHERE THESE COME FROM. Response shapes reuse @nexum/contracts verbatim
 * (`productSchema`, `orderSchema`, `adminCustomerSchema`, …) so a drift between
 * what the API serialises and what the dashboard renders is a parse failure with
 * a field path, not a blank cell. A handful of REQUEST shapes have no home in
 * contracts yet — the API declares them in
 * `apps/api/src/modules/catalog/dto/catalog.dto.ts` and
 * `apps/api/src/modules/orders/dto/orders.dto.ts`, which a `scope:web` project
 * may not import (Nx boundary, by design). They are mirrored below, written to
 * be deleted the day they move into libs/contracts. Flagged in followUps.
 */

// ---------------------------------------------------------------------------
// Products — read
// ---------------------------------------------------------------------------

export const paginatedProductsSchema = paginatedSchema(productSchema);
export type PaginatedProducts = z.infer<typeof paginatedProductsSchema>;

export const paginatedOrdersSchema = paginatedSchema(orderSummarySchema);
export const paginatedCustomersSchema = paginatedSchema(adminCustomerSchema);

export { orderSchema, productSchema, adminCustomerSchema, refundSchema };

// ---------------------------------------------------------------------------
// Products — write
// ---------------------------------------------------------------------------

/**
 * Mirrors the API's `updateVariantSchema`.
 *
 * `version` is REQUIRED, exactly as it is server-side. Making it optional in the
 * form would let an admin silently opt out of optimistic concurrency: two
 * operators editing the same variant would last-write-win and one price change
 * would vanish with no error shown to the person whose edit was lost.
 *
 * `priceGross` is the only price input. Net and tax are DERIVED server-side via
 * @nexum/money's splitGross, so the `net + tax = gross` CHECK constraint cannot
 * be violated by anything this form sends.
 */
export const updateVariantRequestSchema = z
  .object({
    version: z.number().int().min(0),
    sku: z.string().min(1).max(64).optional(),
    name: z.record(localeSchema, z.string().max(120)).nullable().optional(),
    options: z.record(z.string().max(40), z.string().max(80)).optional(),
    priceGross: nonNegativeMinorSchema.optional(),
    compareAtGross: nonNegativeMinorSchema.nullable().optional(),
    taxRateBps: z.number().int().min(0).max(10_000).optional(),
    weightGrams: z.number().int().positive().nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export type UpdateVariantRequest = z.infer<typeof updateVariantRequestSchema>;

/** Adding a variant to an existing product reuses the contract's create shape. */
export const addVariantRequestSchema = createVariantSchema;

/**
 * Mirrors the API's `adjustInventorySchema`.
 *
 * The delta is SIGNED and the reason is MANDATORY, both enforced here so the
 * admin is told before the round trip. A zero delta is rejected because it
 * writes an append-only ledger row that asserts nothing.
 */
export const adjustInventoryRequestSchema = z
  .object({
    delta: z
      .number()
      .int()
      .refine((value) => value !== 0, "Adjustment must not be zero"),
    reason: z.string().min(3).max(500),
  })
  .strict();

export type AdjustInventoryRequest = z.infer<typeof adjustInventoryRequestSchema>;

export const setInventoryPolicyRequestSchema = z
  .object({
    lowStockThreshold: z.number().int().min(0).optional(),
    allowBackorder: z.boolean().optional(),
  })
  .strict();

/**
 * Mirrors the API's `addMediaSchema`, INCLUDING its protocol allowlist.
 *
 * `z.string().url()` alone is not enough and this is not theoretical: it
 * delegates to the WHATWG parser, which accepts `javascript:alert(1)` and
 * `data:text/html,…` as valid URLs. Rendered into an `<img src>`, that is stored
 * XSS whose only prerequisite is an admin-authenticated write — and a
 * compromised staff account is exactly where that starts. Duplicating the guard
 * client-side is defence in depth, not a substitute for the server's.
 */
const httpUrlSchema = z
  .string()
  .url()
  .max(1024)
  .refine((value) => {
    try {
      const { protocol } = new URL(value);
      return protocol === "https:" || protocol === "http:";
    } catch {
      return false;
    }
  }, "URL must use http or https");

export const addMediaRequestSchema = z
  .object({
    objectKey: z.string().min(1).max(512),
    url: httpUrlSchema,
    alt: z.record(localeSchema, z.string().max(300)).default({}),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    sortOrder: z.number().int().min(0).default(0),
  })
  .strict();

export type AddMediaRequest = z.infer<typeof addMediaRequestSchema>;

/** Full replacement, not a patch — ordering is part of the value being set. */
export const setCategoriesRequestSchema = z
  .object({ categoryIds: z.array(idSchema).max(50) })
  .strict();

// ---------------------------------------------------------------------------
// Orders — write
// ---------------------------------------------------------------------------

/**
 * Mirrors the API's `adminTransitionOrderSchema`.
 *
 * Deliberately accepts the FULL OrderStatus enum, exactly as the server schema
 * does. The narrower "what may an operator assign" rule lives in
 * `order-status.ts` and is enforced server-side by `assertAdminMayAssign`.
 * Encoding it twice — once as a validation schema, once as the dropdown's option
 * list — would put the same rule in two places with no test tying them together.
 */
export const transitionOrderRequestSchema = z
  .object({
    status: orderSchema.shape.status,
    note: z.string().max(1000).optional(),
  })
  .strict();

export type TransitionOrderRequest = z.infer<typeof transitionOrderRequestSchema>;

/**
 * Mirrors the API's `createRefundRequestSchema`.
 *
 * `amount` omitted means "the full remaining refundable balance", resolved
 * SERVER-SIDE. That is both the common case and the one an operator is most
 * likely to mistype — and the server bounds any supplied amount by
 * `grandTotal - refundedTotal` regardless of what this form sends.
 */
export const createRefundRequestSchema = z
  .object({
    amount: z.number().int().min(1).optional(),
    reason: refundSchema.shape.reason,
    note: z.string().max(1000).optional(),
    restockVariantIds: z.array(idSchema).default([]),
  })
  .strict();

export type CreateRefundRequest = z.infer<typeof createRefundRequestSchema>;

// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------

/**
 * Aggregate money is `z.number().int()`, NOT `nonNegativeMinorSchema`.
 *
 * This mirrors a decision made deliberately in the API's metrics service and it
 * is worth restating. `Minor` is capped at MINOR_MAX (€20M) because it models a
 * single transactional amount, and minting one above the cap THROWS. A
 * platform-lifetime revenue sum legitimately exceeds €20M, so parsing it as
 * `Minor` would make the dashboard start crashing on a successful business.
 * These figures are display-only and never feed a charge.
 */
const aggregateMinorSchema = z.number().int();

export const revenueSummarySchema = z
  .object({
    grossTotal: aggregateMinorSchema,
    refundedTotal: aggregateMinorSchema,
    /** gross - refunded. The figure that matches the bank. */
    netTotal: aggregateMinorSchema,
    orderCount: z.number().int().min(0),
    averageOrderValue: aggregateMinorSchema,
    currency: z.string().length(3),
    from: z.string(),
    to: z.string(),
  })
  .strict();

export type RevenueSummary = z.infer<typeof revenueSummarySchema>;

export const statusCountSchema = z
  .object({ status: z.string(), count: z.number().int().min(0) })
  .strict();

export const metricsOverviewSchema = z
  .object({
    revenue: revenueSummarySchema,
    statusCounts: z.array(statusCountSchema),
  })
  .strict();

export type MetricsOverview = z.infer<typeof metricsOverviewSchema>;

export const topProductSchema = z
  .object({
    sku: z.string(),
    productName: z.string(),
    unitsSold: z.number().int().min(0),
    revenueGross: aggregateMinorSchema,
  })
  .strict();

export type TopProduct = z.infer<typeof topProductSchema>;

export const lowStockVariantSchema = z
  .object({
    variantId: z.string(),
    sku: z.string(),
    onHand: z.number().int(),
    reserved: z.number().int(),
    available: z.number().int(),
    lowStockThreshold: z.number().int(),
  })
  .strict();

export type LowStockVariant = z.infer<typeof lowStockVariantSchema>;

export const recentOrderSchema = z
  .object({
    orderNumber: z.string(),
    status: z.string(),
    grandTotal: aggregateMinorSchema,
    currency: z.string().length(3),
    placedAt: z.string(),
    customerId: z.string().nullable(),
  })
  .strict();

export type RecentOrder = z.infer<typeof recentOrderSchema>;

// ---------------------------------------------------------------------------
// Re-exports the pages consume, so a page imports from ONE module.
// ---------------------------------------------------------------------------

export {
  createVariantSchema,
  idSchema,
  isoDateTimeSchema,
  productTranslationSchema,
  slugSchema,
};
