import {
  addCartItemSchema,
  addPackToCartSchema,
  cartSchema,
  countryCodeSchema,
  localeSchema,
  updateCartItemSchema,
  type Cart,
  type Locale,
} from "@nexum/contracts";
import { z } from "zod";

import { CART_TOKEN_HEADER, readStoredCartToken, storeCartToken } from "./cart-token";
import { apiRequest, type HttpMethod } from "./http";

/**
 * The cart client.
 *
 * THREE PROPERTIES OF THE API SHAPE THIS FILE, and each of them removes a class
 * of bug outright:
 *
 *  1. NO ENDPOINT ACCEPTS A CART ID. The caller's cart is derived from their
 *     session or their opaque token, so there is no id to tamper with and no
 *     IDOR surface to defend. Nothing in this module can name a cart.
 *  2. NO REQUEST CAN EXPRESS AN AMOUNT. Not a price, not a total, not a
 *     currency. Every figure in the returned `Cart` was computed server-side
 *     from live variants. The schemas below cannot express one, so the storefront
 *     could not send a price even by accident.
 *  3. EVERY MUTATION RETURNS THE WHOLE CART. There is no partial update to merge
 *     into local state and no client-side recomputation of totals — the response
 *     IS the new state.
 *
 * Every route takes `?locale=`, and it matters: the API used to pin Spanish
 * inside its Prisma adapter, so an English shopper's basket came back as
 * "Creatina Monohidrato" with no way to ask otherwise. The locale is a
 * presentation parameter — nothing is persisted from it.
 *
 * Every exported function is `async` even where it only returns another
 * promise. That is load-bearing: outgoing bodies are validated before the
 * request is sent, and in a non-async function that validation would throw
 * SYNCHRONOUSLY — past a `.catch()`, past a `try` around an `await`, and
 * straight through a React event handler that was only prepared for a rejected
 * promise. One failure mode for every failure.
 */

export interface CartRequestOptions {
  /** Display language for line names. Defaults to the API's default (`es`). */
  readonly locale?: Locale;
  /**
   * Explicit guest token, for callers with no `document` — a server component or
   * a route handler holding the token in a cookie of its own.
   *
   * OMITTED means "read the browser cookie". `null` means "deliberately
   * anonymous", which mints a fresh cart. The two are different requests and the
   * distinction is why this is not simply `string | null`.
   */
  readonly cartToken?: string | null;
  readonly signal?: AbortSignal;
}

export interface CartResult {
  readonly cart: Cart;
  /**
   * The token the API minted on THIS request, or null.
   *
   * Non-null only when this request created the cart — reads never re-issue. In
   * a browser it has already been persisted to the cookie; it is surfaced anyway
   * so a server-side caller can put it wherever it keeps credentials.
   */
  readonly issuedToken: string | null;
}

/**
 * Mirrors `applyDiscountSchema` in `apps/api/src/modules/cart/cart.dto.ts`, which
 * lives on the server side of the Nx boundary and so cannot be imported. It is
 * restated rather than skipped because an empty or oversized code is a request
 * we already know the answer to.
 */
export const discountCodeSchema = z.string().trim().min(1).max(64);

/** Mirrors `validateCartSchema`: a destination, or nothing. Never an amount. */
export const validateCartRequestSchema = z
  .object({ countryCode: countryCodeSchema.optional() })
  .strict();

interface CartCall {
  readonly method: HttpMethod;
  readonly path: string;
  readonly body?: unknown;
}

/**
 * One place where the token is attached, the response is parsed and a newly
 * issued token is captured.
 *
 * `cache: "no-store"` on every verb including the reads. A cart is per-visitor
 * state behind a bearer token; a cached one served to a second visitor is the
 * worst cache bug an ecommerce site can have, and Next's default for a fetch
 * inside a server component is not "no-store" for free.
 */
async function cartRequest(
  call: CartCall,
  options: CartRequestOptions,
): Promise<CartResult> {
  const locale = localeSchema.default("es").parse(options.locale);
  const token = options.cartToken === undefined ? readStoredCartToken() : options.cartToken;

  const { data, headers } = await apiRequest({
    method: call.method,
    path: call.path,
    schema: cartSchema,
    query: { locale },
    headers: token === null ? {} : { [CART_TOKEN_HEADER]: token },
    ...(call.body === undefined ? {} : { body: call.body }),
    cache: "no-store",
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });

  // Present only on the request that created the cart. Reading it requires the
  // API to list `x-cart-token` in CORS `exposedHeaders`; without that the header
  // is on the wire but invisible to JS, and the basket silently never persists.
  const issuedToken = headers.get(CART_TOKEN_HEADER);
  if (issuedToken !== null) storeCartToken(issuedToken);

  return { cart: data, issuedToken };
}

/** Fetch the current cart, creating an empty one if the caller has none. */
export async function fetchCart(options: CartRequestOptions = {}): Promise<CartResult> {
  return cartRequest({ method: "GET", path: "/cart" }, options);
}

/**
 * Add a variant to the cart. The VARIANT is the sellable unit — there is no
 * "add product" call, because a product with two sizes has no single price.
 */
export async function addCartItem(
  input: z.infer<typeof addCartItemSchema>,
  options: CartRequestOptions = {},
): Promise<CartResult> {
  return cartRequest(
    { method: "POST", path: "/cart/items", body: addCartItemSchema.parse(input) },
    options,
  );
}

/**
 * Set a line's quantity. ZERO REMOVES THE LINE — that is the API's contract, not
 * a convenience here, which is why the quantity floor is 0 rather than 1.
 */
export async function updateCartItemQuantity(
  itemId: string,
  quantity: number,
  options: CartRequestOptions = {},
): Promise<CartResult> {
  return cartRequest(
    {
      method: "PATCH",
      path: `/cart/items/${encodeURIComponent(itemId)}`,
      body: updateCartItemSchema.parse({ quantity }),
    },
    options,
  );
}

export async function removeCartItem(
  itemId: string,
  options: CartRequestOptions = {},
): Promise<CartResult> {
  return cartRequest(
    { method: "DELETE", path: `/cart/items/${encodeURIComponent(itemId)}` },
    options,
  );
}

/**
 * Add a whole PACK to the cart — a SEPARATE call from `addCartItem`, never a
 * variant id. The API resolves the pack's pinned components server-side and
 * writes THEIR real variants as real cart lines, grouped under one shared
 * `packInstanceId`; nothing about that resolution happens here.
 */
export async function addPackToCart(
  input: z.infer<typeof addPackToCartSchema>,
  options: CartRequestOptions = {},
): Promise<CartResult> {
  return cartRequest(
    { method: "POST", path: "/cart/packs", body: addPackToCartSchema.parse(input) },
    options,
  );
}

/** Remove every component line of one pack instance — atomic, same as adding. */
export async function removePack(
  packInstanceId: string,
  options: CartRequestOptions = {},
): Promise<CartResult> {
  return cartRequest(
    { method: "DELETE", path: `/cart/packs/${encodeURIComponent(packInstanceId)}` },
    options,
  );
}

/** Empty the cart without destroying it — the token stays valid. */
export async function clearCart(options: CartRequestOptions = {}): Promise<CartResult> {
  return cartRequest({ method: "DELETE", path: "/cart" }, options);
}

/**
 * Re-check the cart against live stock, availability, prices and — when a
 * destination is supplied — country restrictions.
 *
 * The returned cart's `problems` array is the thing to render. Each entry has a
 * machine-readable `code` and a server-worded `message`; the storefront must
 * switch on the CODE against `messages/{es,en}.json` and never display the
 * message, which is untranslated English from the API.
 */
export async function validateCart(
  input: z.infer<typeof validateCartRequestSchema> = {},
  options: CartRequestOptions = {},
): Promise<CartResult> {
  return cartRequest(
    {
      method: "POST",
      path: "/cart/validate",
      body: validateCartRequestSchema.parse(input),
    },
    options,
  );
}

export async function applyDiscountCode(
  codes: string | readonly string[],
  options: CartRequestOptions = {},
): Promise<CartResult> {
  const submitted = typeof codes === "string" ? [codes] : [...codes];
  const parsed = submitted.map((code) => discountCodeSchema.parse(code));
  const body = parsed.length === 1 && parsed[0] !== undefined
    ? { code: parsed[0] }
    : { codes: parsed };
  return cartRequest({ method: "PUT", path: "/cart/discount", body }, options);
}

export async function removeDiscountCode(
  options: CartRequestOptions = {},
): Promise<CartResult> {
  return cartRequest({ method: "DELETE", path: "/cart/discount" }, options);
}
