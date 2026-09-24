/**
 * The storefront's type vocabulary.
 *
 * THIS MODULE DECLARES NOTHING. Every name below is re-exported from
 * `@nexum/contracts`, which owns the platform's shapes as zod schemas and
 * derives the static types from them (`z.infer`). One declaration therefore
 * yields the validator, the type and the OpenAPI fragment, and they cannot
 * drift, because there is only one of them.
 *
 * DO NOT reintroduce a storefront-local `Product` or `Cart`. That would be a
 * second definition of a noun `@nexum/contracts` already owns, and two
 * definitions of the same noun in one app is exactly how a display component
 * ends up reading a field the server stopped sending.
 *
 * WHY THE FILE SURVIVES AT ALL rather than every component importing
 * `@nexum/contracts` directly: this is a CURATED list. `@nexum/contracts` also
 * exports the admin write shapes and, critically, a `Product` type that is the
 * WIDE projection — it carries `inventory.onHand`, `reserved` and
 * `lowStockThreshold`, our sell-through rate and reorder points. The public
 * catalog routes serve `PublicProduct`, and the storefront must never render
 * anything else. Naming the customer-safe subset here means a component that
 * reaches for the wide shape has to import it from somewhere this file
 * deliberately is not, and that import is visible in review.
 *
 * NOTHING HERE IS A VALUE. These are `export type` re-exports only, so this
 * module contributes zero bytes to a client bundle and cannot become a second
 * place where parsing happens. Parsing belongs to `@/lib/api`, which validates
 * every response against the same contracts schemas these types come from.
 */

export type {
  // --- Catalog ---------------------------------------------------------------
  /** THE product shape served by `GET /v1/products` and `/v1/products/:slug`. */
  PublicProduct,
  /** A sellable unit. The variant carries the SKU, the price and the stock. */
  PublicProductVariant,
  /** Stock as a shopper may see it: `available` + `allowBackorder`, nothing more. */
  PublicInventory,
  /** Per-locale product copy. Resolve against the active locale, never index [0]. */
  ProductTranslation,
  /** Product imagery. `alt` is per-locale copy like any other user-facing string. */
  MediaAsset,
  /** A category as embedded in a product payload. */
  Category,
  /** A category as returned by `GET /v1/categories`, with its visible product count. */
  CategoryListItem,
  /** VAT-inclusive `gross` is the headline figure; `net`/`tax` are for breakdowns. */
  Price,

  // --- Blog ------------------------------------------------------------------
  PublicBlogPost,
  PublicBlogPostSummary,
  BlogPostTranslation,
  BlogPostSummaryTranslation,
  BlogCategory,

  // --- Cart ------------------------------------------------------------------
  Cart,
  CartItem,
  CartTotals,
  /**
   * A blocking condition on a cart line. Switch on `code` (a closed enum) and
   * render a translated string — `message` is server-worded and untranslated.
   */
  CartProblem,

  // --- Shipping --------------------------------------------------------------
  /** One selectable shipping method. Its `id` is the `shippingMethodId` checkout requires. */
  ShippingOptionDto,
  ShippingQuoteResponse,

  // --- Primitives ------------------------------------------------------------
  /** Integer MINOR units. Format only through `@nexum/money`. */
  Minor,
  Money,
  CurrencyCode,
  CountryCode,
  Locale,
  /** Cursor-paginated envelope: `{ items, nextCursor, hasMore }`. */
  Paginated,
  /** The uniform non-2xx body. Branch on `error.code`, never on the message. */
  ErrorEnvelope,
  ErrorCode,
  FieldError,
} from "@nexum/contracts";
