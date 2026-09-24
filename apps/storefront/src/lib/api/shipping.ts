import {
  freeShippingThresholdResponseSchema,
  servicePointSearchRequestSchema,
  servicePointSearchResponseSchema,
  type Money,
  type ServicePointSearchResponse,
} from "@nexum/contracts";
import type { z } from "zod";

import { apiRequest } from "./http";

/**
 * The free-shipping threshold that holds wherever the customer ships to, or
 * null when the API's rates do not share one.
 *
 * READ FROM THE API, NEVER HARD-CODED. The rate rows are what checkout
 * actually applies; a "250" typed into the storefront would keep promising
 * free shipping the day an operator changes the rates.
 *
 * The number it is compared with is the cart's subtotal after discount — see
 * `lib/cart/free-shipping.ts`, which mirrors the API's `qualifyingSubtotal`.
 */
export async function fetchFreeShippingThreshold(
  options: { readonly signal?: AbortSignal } = {},
): Promise<Money | null> {
  const { data } = await apiRequest({
    method: "GET",
    path: "/shipping/free-shipping",
    schema: freeShippingThresholdResponseSchema,
    // Called from the browser (cart page, drawer): Next's data cache does not
    // apply there, and the answer changes only when an operator edits rates.
    cache: "no-store",
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });
  return data.threshold;
}

/**
 * Pickup points of ONE shipping rate's carrier near a postcode
 * (`POST /v1/shipping/service-points`, Sendcloud spec §3.2).
 *
 * Browser → API directly, like the quote (and in the quote's throttle bucket):
 * proxying it through a route handler would put every shopper in one
 * per-socket bucket. It needs no cart token — the answer depends only on the
 * rate and the destination.
 *
 * Every outcome the checkout renders — OK, ADDRESS_NOT_FOUND, NONE_NEARBY,
 * UNAVAILABLE — is a parsed 200. Only a stale/forged rate (404) or a HOME rate
 * (400) throws an `ApiError`, which the picker treats like UNAVAILABLE.
 */
export async function fetchServicePoints(
  input: z.input<typeof servicePointSearchRequestSchema>,
  options: { readonly signal?: AbortSignal } = {},
): Promise<ServicePointSearchResponse> {
  const { data } = await apiRequest({
    method: "POST",
    path: "/shipping/service-points",
    schema: servicePointSearchResponseSchema,
    body: servicePointSearchRequestSchema.parse(input),
    cache: "no-store",
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });
  return data;
}
