import { currentPromotionResponseSchema, type Promotion } from "@nexum/contracts";

import { apiRequest } from "./http";

/**
 * How long a page may serve a cached answer. A promotion starts and ends at
 * fixed instants, and the banner hides itself in the browser at `endsAt`, so a
 * few minutes of staleness only delays a START.
 */
const PROMOTION_REVALIDATE_SECONDS = 300;

/**
 * The promotion running now (`GET /v1/promotions/current`), or null.
 *
 * NULL ON ANY FAILURE: this feeds a banner, never a price. The cart and the
 * order compute the free units themselves, server-side, so an API blip here
 * costs the advert and nothing else — it must not take a page down with it.
 */
export async function fetchCurrentPromotion(): Promise<Promotion | null> {
  try {
    const { data } = await apiRequest({
      method: "GET",
      path: "/promotions/current",
      schema: currentPromotionResponseSchema,
      revalidate: PROMOTION_REVALIDATE_SECONDS,
    });
    return data.promotion;
  } catch {
    return null;
  }
}
