import { orderStatusResponseSchema } from "@nexum/contracts";
import type { z } from "zod";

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

/**
 * The API applies this prefix to every routed endpoint via `setGlobalPrefix`
 * (`API_GLOBAL_PREFIX` in `apps/api/src/common/api-paths.ts`). It is spelled out
 * here rather than imported because a `scope:web` app may not depend on a
 * `scope:server` one — the Nx boundary that keeps Prisma out of this bundle. The
 * cost of that boundary is this one duplicated string; the `.strict()` parse
 * below and the storefront-e2e smoke both fail loudly if it ever goes stale.
 */
const API_VERSION_PREFIX = "v1";

function apiUrl(): string {
  const url = process.env.NEXT_PUBLIC_API_URL;
  if (!url) throw new Error("NEXT_PUBLIC_API_URL is not set");
  return url;
}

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
 */
export async function fetchOrderPaymentStatus(
  orderNumber: string,
  init: { readonly signal?: AbortSignal } = {},
): Promise<OrderPaymentStatus> {
  const url = new URL(
    `/${API_VERSION_PREFIX}/payments/orders/${encodeURIComponent(orderNumber)}/status`,
    apiUrl(),
  );

  const res = await fetch(url.toString(), {
    cache: "no-store",
    ...(init.signal ? { signal: init.signal } : {}),
  });

  if (res.status === 404) {
    throw new OrderNotFoundError(orderNumber);
  }

  if (!res.ok) {
    throw new Error(`Order status request failed (${res.status})`);
  }

  // `res.json()` is typed `any` by the DOM lib; capture as `unknown` and earn
  // the type by parsing.
  const data: unknown = await res.json();
  return orderStatusResponseSchema.parse(data);
}
