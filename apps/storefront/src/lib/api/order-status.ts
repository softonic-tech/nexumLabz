import { orderStatusResponseSchema } from "@nexum/contracts";
import type { z } from "zod";

import { ApiError, apiRequest } from "./http";

/**
 * The one client for the platform API's public payment-status endpoint.
 *
 * WHY THIS EXISTS AT ALL. An order becomes PAID only when a signature-verified
 * webhook whose reported amount matches ours lands on the API. The browser
 * coming back from the hosted payment page therefore knows nothing — it must
 * ASK, repeatedly, until the answer stops changing. Anything the return URL
 * itself claims about success is forgeable by editing the address bar.
 *
 * The response is parsed, never asserted: `orderStatusResponseSchema` is
 * `.strict()`, so a drifted API shape fails here rather than rendering "paid"
 * off a field that no longer means what it did.
 */
export type OrderPaymentStatus = z.infer<typeof orderStatusResponseSchema>;

/** Raised when the API says this order number does not exist. */
export class OrderNotFoundError extends Error {
  constructor(orderNumber: string) {
    super(`No order found for ${orderNumber}`);
    this.name = "OrderNotFoundError";
  }
}

/**
 * Fetch the settlement state of one order.
 *
 * `cache: "no-store"` is not a nicety — the whole point of this call is that the
 * answer changes underneath us, and a cached 202-equivalent would leave the
 * processing screen spinning forever on a stale body.
 *
 * A 404 becomes a DISTINCT error type so the polling screen can stop; every
 * other failure stays an `ApiError` the caller retries. Collapsing the two would
 * either give up on a transient 503 or poll forever on an order that will never
 * exist.
 */
export async function fetchOrderPaymentStatus(
  orderNumber: string,
  init: { readonly signal?: AbortSignal } = {},
): Promise<OrderPaymentStatus> {
  try {
    const { data } = await apiRequest({
      path: `/payments/orders/${encodeURIComponent(orderNumber)}/status`,
      schema: orderStatusResponseSchema,
      cache: "no-store",
      ...(init.signal === undefined ? {} : { signal: init.signal }),
    });
    return data;
  } catch (error: unknown) {
    if (error instanceof ApiError && error.isNotFound) {
      throw new OrderNotFoundError(orderNumber);
    }
    throw error;
  }
}
