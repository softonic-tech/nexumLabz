import { z } from "zod";
import { productStatusSchema, taxClassSchema } from "./enums";
import {
  countryCodeSchema,
  idSchema,
  isoDateTimeSchema,
  localeSchema,
  slugSchema,
} from "./common";
import { currencyCodeSchema, nonNegativeMinorSchema } from "./money";

/**
 * Catalog: products, variants, prices, media, categories, batches, inventory.
 *
 * The central modelling decision: the VARIANT is the sellable unit. It carries
 * the SKU, the price, the weight and the stock. A single-variant product still
 * gets exactly one variant row — special-casing "simple products" now means
 * rewriting every order, cart and inventory query the day a second size ships.
 */

/** Per-locale product copy. Product text is the one surface that would otherwise escape i18n. */
export const productTranslationSchema = z
  .object({
    locale: localeSchema,
    name: z.string().min(1).max(200),
    shortDescription: z.string().max(500),
    description: z.string().max(20_000),
  })
  .strict();

export type ProductTranslation = z.infer<typeof productTranslationSchema>;

export const mediaAssetSchema = z
  .object({
    id: idSchema,
    url: z.string().url(),
    /** Alt text is per-locale: it is user-facing copy like any other. */
    alt: z.record(localeSchema, z.string().max(300)),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    sortOrder: z.number().int().min(0),
  })
  .strict();

export type MediaAsset = z.infer<typeof mediaAssetSchema>;

export const categorySchema = z
  .object({
    id: idSchema,
    slug: slugSchema,
    name: z.record(localeSchema, z.string().min(1).max(120)),
    sortOrder: z.number().int().min(0),
  })
  .strict();

export type Category = z.infer<typeof categorySchema>;

/**
 * A price as the storefront consumes it.
 *
 * EU consumer prices are displayed VAT-INCLUSIVE (Price Indication Directive),
 * so `gross` is the headline figure and `net`/`tax` are carried alongside for
 * the cart breakdown and the invoice. Storing all three avoids recomputing tax
 * at display time, which is how a rendered total drifts from the charged one.
 */
export const priceSchema = z
  .object({
    currency: currencyCodeSchema,
    net: nonNegativeMinorSchema,
    tax: nonNegativeMinorSchema,
    gross: nonNegativeMinorSchema,
    /** Pre-discount reference price. Null when not on sale. */
    compareAtGross: nonNegativeMinorSchema.nullable(),
    taxRateBps: z.number().int().min(0).max(10_000),
  })
  .strict();

export type Price = z.infer<typeof priceSchema>;

/**
 * Batch / lot traceability.
 *
 * Not optional garnish: the live Spanish FAQ already promises "cada pedido
 * incluye el ID de lote y acceso al certificado de análisis". That is a
 * contractual commitment, so the shipped batch is recorded on the order line.
 */
export const batchSchema = z
  .object({
    id: idSchema,
    lotCode: z.string().min(1).max(64),
    purityPercent: z.number().min(0).max(100),
    testedAt: isoDateTimeSchema,
    testMethod: z.string().max(64),
    /** Signed, expiring URL. Null when the COA is not yet published. */
    coaUrl: z.string().url().nullable(),
    expiresAt: isoDateTimeSchema.nullable(),
  })
  .strict();

export type Batch = z.infer<typeof batchSchema>;

/**
 * Stock for one variant.
 *
 * `available` is derived (`onHand - reserved`) and is the ONLY number a
 * customer-facing surface should read: showing `onHand` sells stock that is
 * already inside someone else's in-flight checkout.
 */
export const inventoryItemSchema = z
  .object({
    variantId: idSchema,
    onHand: z.number().int().min(0),
    reserved: z.number().int().min(0),
    available: z.number().int().min(0),
    lowStockThreshold: z.number().int().min(0),
    allowBackorder: z.boolean(),
  })
  .strict();

export type InventoryItem = z.infer<typeof inventoryItemSchema>;

export const productVariantSchema = z
  .object({
    id: idSchema,
    productId: idSchema,
    sku: z.string().min(1).max(64),
    /** e.g. { es: "10 mg", en: "10 mg" }. Null for single-variant products. */
    name: z.record(localeSchema, z.string().max(120)).nullable(),
    /** Option values keyed by option name, e.g. { size: "10mg" }. */
    options: z.record(z.string().max(40), z.string().max(80)),
    price: priceSchema,
    /** Grams. Non-null on physical goods — weight-based shipping depends on it. */
    weightGrams: z.number().int().positive().nullable(),
    inventory: inventoryItemSchema,
    batch: batchSchema.nullable(),
    isActive: z.boolean(),
    /** Optimistic concurrency token; a stale write is rejected, not merged. */
    version: z.number().int().min(0),
  })
  .strict();

export type ProductVariant = z.infer<typeof productVariantSchema>;

/**
 * A product as returned to the storefront and dashboard.
 *
 * NOTE for the R8 storefront cutover: this is NOT the WooCommerce `Product`
 * shape in apps/storefront/src/lib/types.ts. That one mirrors the Woo wire
 * format (string minor units, nested `prices`) and stays untouched until the
 * cutover. The two are deliberately separate types; do not merge them.
 */
export const productSchema = z
  .object({
    id: idSchema,
    slug: slugSchema,
    status: productStatusSchema,
    taxClass: taxClassSchema,
    translations: z.array(productTranslationSchema).min(1),
    variants: z.array(productVariantSchema).min(1),
    media: z.array(mediaAssetSchema),
    categories: z.array(categorySchema),
    /** ISO country codes this product may NOT ship to. Enforced in cart validation. */
    restrictedCountries: z.array(countryCodeSchema),
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
    /** Soft delete. A non-null value hides the product everywhere but preserves order history. */
    deletedAt: isoDateTimeSchema.nullable(),
  })
  .strict();

export type Product = z.infer<typeof productSchema>;

// ---------------------------------------------------------------------------
// Admin write shapes
// ---------------------------------------------------------------------------

export const createVariantSchema = z
  .object({
    sku: z.string().min(1).max(64),
    name: z.record(localeSchema, z.string().max(120)).nullable().default(null),
    options: z.record(z.string().max(40), z.string().max(80)).default({}),
    /** Admin supplies GROSS (what the customer sees); the API derives net and tax. */
    priceGross: nonNegativeMinorSchema,
    compareAtGross: nonNegativeMinorSchema.nullable().default(null),
    currency: currencyCodeSchema,
    weightGrams: z.number().int().positive().nullable().default(null),
    initialStock: z.number().int().min(0).default(0),
    lowStockThreshold: z.number().int().min(0).default(5),
    allowBackorder: z.boolean().default(false),
  })
  .strict();

export type CreateVariant = z.infer<typeof createVariantSchema>;

export const createProductSchema = z
  .object({
    slug: slugSchema,
    status: productStatusSchema.default("DRAFT"),
    taxClass: taxClassSchema.default("STANDARD"),
    translations: z.array(productTranslationSchema).min(1),
    variants: z.array(createVariantSchema).min(1),
    categoryIds: z.array(idSchema).default([]),
    restrictedCountries: z.array(countryCodeSchema).default([]),
  })
  .strict();

export type CreateProduct = z.infer<typeof createProductSchema>;

export const updateProductSchema = createProductSchema
  .omit({ variants: true })
  .partial()
  .strict();

export type UpdateProduct = z.infer<typeof updateProductSchema>;

/** Public catalog filters. Pagination is supplied separately by paginationQuerySchema. */
export const productListQuerySchema = z
  .object({
    category: slugSchema.optional(),
    search: z.string().max(120).optional(),
    sort: z.enum(["newest", "price_asc", "price_desc", "name"]).default("newest"),
    cursor: idSchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(24),
  })
  .strict();

export type ProductListQuery = z.infer<typeof productListQuerySchema>;
