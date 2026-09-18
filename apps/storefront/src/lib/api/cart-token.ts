import { z } from "zod";

/**
 * The guest cart credential, and where the browser keeps it.
 *
 * HOW THE API MODELS A GUEST CART. No cart endpoint accepts a cart id. Identity
 * is either an authenticated session or an opaque 43-character base64url token
 * that the API mints ONCE — on the request that creates the cart — and returns
 * in the `x-cart-token` RESPONSE header, never in the body and never in a URL.
 * Every subsequent request presents it in the `x-cart-token` REQUEST header. A
 * client that loses the token does not lose access to someone else's cart; it
 * simply gets a new, empty one.
 *
 * WHY A COOKIE AND NOT `localStorage`. The token has to survive a full page
 * navigation, and the storefront is server-rendered: a cookie is the only client
 * store that a future server component or route handler can also read, without
 * a round trip to hydrate. It cannot be HttpOnly — JS has to attach it as a
 * header — which is a real, acknowledged exposure to XSS on the page. The
 * mitigation is that the token is scoped to a cart and nothing else: it cannot
 * read an order, an address or a customer record.
 */

/**
 * Duplicated from `CART_TOKEN_HEADER` in `apps/api/src/modules/cart/cart.constants.ts`.
 * A `scope:web` app may not import from a `scope:server` one, so the header name
 * is restated rather than shared. Every cart call fails visibly if it drifts.
 */
export const CART_TOKEN_HEADER = "x-cart-token";

/** Client-side cookie holding the token. Not HttpOnly by necessity — see above. */
export const CART_TOKEN_COOKIE = "nexum_cart_token";

/**
 * Matches `CART_TTL_DAYS` on the API (30). The server-side TTL is SLIDING — every
 * mutation pushes `expiresAt` forward — so the cookie is re-written on each
 * successful cart response rather than left to expire from its first issue.
 */
export const CART_TOKEN_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/**
 * The token's shape, per `CART_TOKEN_BYTES`/`CART_TOKEN_ENCODED_LENGTH` on the
 * API: 32 random bytes, base64url, unpadded.
 *
 * Validated on the way OUT of storage as well as in. A cookie is attacker-
 * writable in a way a response header is not, and sending a malformed value
 * costs a request that returns 400 — checking here means a corrupted cookie
 * degrades to "new empty cart" instead of a hard failure the shopper cannot
 * clear without opening devtools.
 */
export const cartTokenSchema = z
  .string()
  .length(43)
  .regex(/^[A-Za-z0-9_-]+$/, "Cart token must be base64url");

/** Reads the stored token. Null in a server context, or when nothing valid is stored. */
export function readStoredCartToken(): string | null {
  if (typeof document === "undefined") return null;

  let cookieString: string;
  try {
    // A restricted in-app-browser WebView can throw a SecurityError on
    // `document.cookie` access in some sandboxed configurations — no stored
    // token reads exactly like no cart has ever existed for this browser.
    cookieString = document.cookie;
  } catch {
    return null;
  }

  const match = new RegExp(`(?:^|;\\s*)${CART_TOKEN_COOKIE}=([^;]*)`).exec(cookieString);
  const raw = match?.[1];
  if (raw === undefined) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // A cookie written by something other than us, percent-encoded badly.
    return null;
  }

  const parsed = cartTokenSchema.safeParse(decoded);
  return parsed.success ? parsed.data : null;
}

/**
 * Persists a token issued by the API. A no-op on the server, and a no-op for a
 * value that is not a well-formed token — we never write junk we would then have
 * to defend against reading.
 */
export function storeCartToken(token: string): void {
  if (typeof document === "undefined") return;
  if (!cartTokenSchema.safeParse(token).success) return;

  // `secure` only over HTTPS: setting it on a plain-http dev origin makes the
  // browser drop the cookie silently, which reads as "the cart never persists".
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; secure" : "";
  try {
    // A write that cannot happen (restricted WebView SecurityError) degrades
    // to "cart does not persist this visit" — one request, not a crash.
    document.cookie =
      `${CART_TOKEN_COOKIE}=${encodeURIComponent(token)}` +
      `; path=/; max-age=${CART_TOKEN_MAX_AGE_SECONDS}; samesite=lax${secure}`;
  } catch {
    // Fail silently — see above.
  }
}

/** Forgets the stored token — used after checkout, and on sign-in once the cart is merged. */
export function clearStoredCartToken(): void {
  if (typeof document === "undefined") return;
  try {
    document.cookie = `${CART_TOKEN_COOKIE}=; path=/; max-age=0; samesite=lax`;
  } catch {
    // Fail silently — see `storeCartToken`.
  }
}
