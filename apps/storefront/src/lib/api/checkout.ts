import {
  checkoutSessionResponseSchema,
  createCheckoutSessionSchema,
  shippingQuoteRequestSchema,
  shippingQuoteResponseSchema,
  type ShippingQuoteResponse,
} from "@nexum/contracts";
import type { z } from "zod";

import { CART_TOKEN_HEADER, readStoredCartToken } from "./cart-token";
import { apiRequest } from "./http";

/**
 * Checkout: pricing delivery, then handing the shopper to the payment provider.
 *
 * WHAT THE REQUEST CANNOT SAY is the important part of both calls below. Neither
 * schema has an amount, a total or a weight. The grand total is recomputed
 * server-side from live variants, tax rules and the selected shipping rate, and
 * a client that could state its own subtotal could buy the free-shipping bracket
 * for nothing.
 *
 * WHAT THE RESPONSE DOES NOT MEAN is the second: `checkoutUrl` is a redirect to a
 * hosted payment page, and arriving back from it proves nothing. An order becomes
 * PAID only via a signature-verified webhook, so the return screen polls
 * `fetchOrderPaymentStatus` instead of believing the redirect it arrived on.
 */

export interface CheckoutRequestOptions {
  /** Explicit guest token for callers with no `document`. Omit to read the cookie. */
  readonly cartToken?: string | null;
  readonly signal?: AbortSignal;
}

/**
 * Price delivery for the caller's cart to one destination.
 *
 * A POST for a read, deliberately: the answer is a function of the caller's
 * CART, which the request does not name. A GET keyed on a URL that omits the
 * varying input is exactly the shape an intermediary would cache — two shoppers,
 * two baskets, one URL, one price.
 *
 * "We do not ship there" comes back as a 200 with `destinationServed: false` and
 * an empty `options`, NOT as an error. A shopper changing the country dropdown
 * is asking an ordinary question; callers must render that case rather than
 * catch it.
 */
export async function fetchShippingQuote(
  input: z.input<typeof shippingQuoteRequestSchema>,
  options: CheckoutRequestOptions = {},
): Promise<ShippingQuoteResponse> {
  const { data } = await apiRequest({
    method: "POST",
    path: "/shipping/quote",
    schema: shippingQuoteResponseSchema,
    body: shippingQuoteRequestSchema.parse(input),
    headers: cartTokenHeader(options),
    cache: "no-store",
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });

  return data;
}

/**
 * A key scoping one checkout attempt, so a retry replays instead of charging twice.
 *
 * WHY THE CALLER GENERATES IT AND NOT THE SERVER: the whole point is that a
 * proxy timeout, a double-clicked button or a mobile browser replaying on
 * reconnect all send the SAME key, and only the client knows those are one
 * intent. A server-generated key would be new on every retry, which is the
 * behaviour idempotency exists to prevent.
 *
 * Generate this ONCE when the customer reaches the payment step and reuse it for
 * every retry of that attempt; a new key means a new order.
 *
 * `checkout-form.tsx` calls this directly in its render body (a lazy-ref-init,
 * not inside an effect), so an unguarded throw here is a render-phase crash,
 * not a swallowed rejection. `crypto.randomUUID()` has been in Safari/WebKit
 * since 15.4 (2022), so an environment lacking it is unlikely in practice —
 * but a restricted in-app-browser WebView is exactly the kind of environment
 * that might strip or sandbox it, and the fallback is free.
 */
export function newIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  // `getRandomValues` is far more widely supported than `randomUUID` itself —
  // build a v4 UUID by hand from it.
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    // `noUncheckedIndexedAccess` types these as possibly-undefined even
    // though a fixed-length `Uint8Array` never has holes — `?? 0` documents
    // that rather than asserting it away.
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  // No `crypto` at all: this key only needs to be unique across one
  // shopper's own retries, not unpredictable, so a `Math.random()` fallback
  // is an acceptable last resort rather than leaving checkout unusable.
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
}

export interface StartCheckoutOptions extends CheckoutRequestOptions {
  /** Send one. Without it a double-submitted checkout creates two orders. */
  readonly idempotencyKey?: string;
}

/**
 * Reserve stock, create the order, and open a hosted payment session.
 *
 * `cartId` is a CROSS-CHECK, not an authorisation: the service acts solely on
 * the cart the actor's token owns and refuses a mismatch. Sending someone else's
 * cart id does not reach their cart, it fails.
 *
 * Note what a caller must have gathered before this is callable: an email, a
 * shipping address with EXPLICIT nulls for `company`/`line2`/`region`/`phone`
 * (the address schema is `.nullable()`, not `.nullish()`, so those keys are
 * required), a `shippingMethodId` from `fetchShippingQuote`, and the terms
 * version the customer accepted.
 */
export async function startCheckout(
  input: z.input<typeof createCheckoutSessionSchema>,
  options: StartCheckoutOptions = {},
): Promise<z.output<typeof checkoutSessionResponseSchema>> {
  const parsed = createCheckoutSessionSchema.parse(input);
  // `traffic` (NX-20) travels only when there is something in it: an API that
  // predates the field refuses unknown keys, so a null one would fail every
  // checkout for the length of a deploy that ships the storefront first.
  const { traffic, ...withoutTraffic } = parsed;
  const { data } = await apiRequest({
    method: "POST",
    path: "/checkout",
    schema: checkoutSessionResponseSchema,
    body: traffic === null ? withoutTraffic : parsed,
    headers: {
      ...cartTokenHeader(options),
      ...(options.idempotencyKey === undefined
        ? {}
        : { "Idempotency-Key": options.idempotencyKey }),
    },
    cache: "no-store",
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });

  return data;
}

/** The one header that proves which cart is being priced or bought. */
function cartTokenHeader(options: CheckoutRequestOptions): Record<string, string> {
  const token = options.cartToken === undefined ? readStoredCartToken() : options.cartToken;
  return token === null ? {} : { [CART_TOKEN_HEADER]: token };
}
