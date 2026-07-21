import { z } from "zod";

/**
 * WooCommerce Store API + CoCart shapes.
 *
 * These are declared as zod SCHEMAS, not bare interfaces, because everything in
 * this file describes bytes that arrive from an external server. The exported
 * `type` is derived from the schema (`z.infer`) so there is exactly one source
 * of truth: the schema validates the response at runtime and produces the static
 * type at compile time. `apps/storefront/src/lib/wp/*` parses every response
 * through these — the `Product[]` a caller receives is therefore a fact about
 * what WordPress actually returned, not an unchecked cast of `res.json()`.
 *
 * The object schemas intentionally STRIP unknown keys (zod's default) rather
 * than `.strict()`: the real Store API returns many more fields than the
 * storefront reads (sku, permalink, variations, …), and rejecting them would
 * make every response fail to parse. Only the subset the UI consumes is
 * declared and validated.
 */

/** WooCommerce Store API price block (amounts are strings in minor units). */
export const productPricesSchema = z.object({
  price: z.string(),
  regular_price: z.string(),
  sale_price: z.string(),
  currency_code: z.string(),
  currency_symbol: z.string(),
  currency_minor_unit: z.number(),
});
export type ProductPrices = z.infer<typeof productPricesSchema>;

export const productImageSchema = z.object({
  id: z.number(),
  src: z.string(),
  alt: z.string(),
});
export type ProductImage = z.infer<typeof productImageSchema>;

export const productCategorySchema = z.object({
  id: z.number(),
  name: z.string(),
  slug: z.string(),
});
export type ProductCategory = z.infer<typeof productCategorySchema>;

/**
 * Store API product. Prices are public (no gating in this storefront) and, since
 * mu-plugin v2.0.0, unconditionally present — so `prices` is required, not
 * nullable. A product that arrives without a price block is a genuine backend
 * fault and the parse throws rather than rendering an unpriced card.
 */
export const productSchema = z.object({
  id: z.number(),
  name: z.string(),
  slug: z.string(),
  short_description: z.string(),
  description: z.string(),
  on_sale: z.boolean(),
  prices: productPricesSchema,
  images: z.array(productImageSchema),
  categories: z.array(productCategorySchema),
});
export type Product = z.infer<typeof productSchema>;

/** The Store API products endpoint always returns an array (even for a slug filter). */
export const productListSchema = z.array(productSchema);

/** CoCart v2 cart item (subset). */
export const cartItemSchema = z.object({
  item_key: z.string(),
  id: z.number(),
  name: z.string(),
  quantity: z.object({ value: z.number() }),
  totals: z.object({ total: z.string() }),
  featured_image: z.string(),
});
export type CartItem = z.infer<typeof cartItemSchema>;

/** CoCart v2 cart (subset). */
export const cartSchema = z.object({
  items: z.array(cartItemSchema),
  item_count: z.number(),
  totals: z.object({
    total: z.string(),
    currency_code: z.string(),
    currency_minor_unit: z.number(),
  }),
});
export type Cart = z.infer<typeof cartSchema>;

/** CoCart / WP REST error envelope, used only to surface a message on a non-2xx. */
export const wpErrorSchema = z.object({ message: z.string() });
