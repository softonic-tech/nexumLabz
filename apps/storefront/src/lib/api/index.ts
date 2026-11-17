/**
 * The storefront's typed client for the platform API.
 *
 * ONE import surface, so a page never has to know which file a call lives in and
 * a later split does not touch every call site:
 *
 * ```ts
 * import { fetchProducts, addCartItem, ApiError } from "@/lib/api";
 * ```
 *
 * Everything below is a hand-written fetch wrapper around a schema from
 * `@nexum/contracts`. There is no generated client — contracts is zod schemas
 * only — so the discipline that keeps this honest is that no module here
 * declares a response shape of its own. Types come from the contract; this
 * layer supplies URLs, caching and credentials.
 */

export {
  API_VERSION_PREFIX,
  ApiError,
  apiOrigin,
  apiRequest,
  apiUrl,
  isApiError,
  type ApiRequestOptions,
  type ApiResponse,
  type HttpMethod,
  type QueryParams,
  type QueryValue,
  type Schema,
} from "./http";

export {
  CART_TOKEN_COOKIE,
  CART_TOKEN_HEADER,
  CART_TOKEN_MAX_AGE_SECONDS,
  cartTokenSchema,
  clearStoredCartToken,
  readStoredCartToken,
  storeCartToken,
} from "./cart-token";

export {
  CATALOG_MAX_PAGE_SIZE,
  CATALOG_REVALIDATE_SECONDS,
  fetchAllProducts,
  fetchCategories,
  fetchProductBySlug,
  fetchProducts,
  productListRequestSchema,
  type CatalogFetchOptions,
  type ProductListOptions,
  fetchProductAddOns,
  fetchProductPackComponents,
} from "./catalog";

export { sendContactMessage, type ContactSubmission } from "./contact";
export { recordVisit } from "./traffic";
export { requestEmailOffer, type EmailOfferSubmission } from "./email-offer";

export {
  submitAffiliateApplication,
  type AffiliateApplicationSubmission,
} from "./affiliate";

export { visitPartnerLink } from "./partner-links";

export { fetchCoaPdf, productCoaFileHref, productCoaHref } from "./coa";
export { certificateFileHref, certificatePreviewHref, fetchCertificates } from "./certificates";

export {
  addCartItem,
  addPackToCart,
  applyDiscountCode,
  clearCart,
  discountCodeSchema,
  fetchCart,
  removeCartItem,
  removeDiscountCode,
  removePack,
  updateCartItemQuantity,
  validateCart,
  validateCartRequestSchema,
  type CartRequestOptions,
  type CartResult,
} from "./cart";

export {
  fetchShippingQuote,
  newIdempotencyKey,
  startCheckout,
  type CheckoutRequestOptions,
  type StartCheckoutOptions,
} from "./checkout";

export { fetchFreeShippingThreshold, fetchServicePoints } from "./shipping";
export { fetchCurrentPromotion } from "./promotions";

export {
  OrderNotFoundError,
  fetchOrderPaymentStatus,
  type OrderPaymentStatus,
} from "./order-status";

export {
  BLOG_MAX_PAGE_SIZE,
  BLOG_REVALIDATE_SECONDS,
  fetchAllBlogPosts,
  fetchBlogPostBySlug,
  fetchBlogPosts,
  type BlogFetchOptions,
  type BlogListOptions,
} from "./blog";
