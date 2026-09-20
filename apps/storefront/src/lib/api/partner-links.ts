import { partnerLinkVisitResponseSchema, type PartnerLinkVisitResponse } from "@nexum/contracts";
import { apiRequest } from "./http";

/**
 * Record a vanity-link visit (`nexumlabs.eu/<slug>`) and learn whether the
 * affiliate has a live code to auto-apply.
 *
 * CALLED SERVER-SIDE ONLY, from `[partnerSlug]/route.ts` — never from the
 * browser. Only a Route Handler (or middleware) can set the resulting cookie
 * in Next 15 (see that file's own doc comment), so this is one of the rare
 * storefront calls that is proxied through our own server rather than made
 * directly from the client — see `THROTTLE_RULES.partnerLinkVisit`'s own
 * comment on the API side for why that route's rate limit is sized for the
 * whole site's traffic rather than for one visitor.
 *
 * Throws `ApiError` on failure, like every other call in this client — an
 * unknown or retired slug is a 404 (`isApiError(error) && error.isNotFound`),
 * which the caller turns into `notFound()`.
 */
export async function visitPartnerLink(slug: string): Promise<PartnerLinkVisitResponse> {
  const { data } = await apiRequest({
    method: "POST",
    path: `/partner-links/${encodeURIComponent(slug)}/visit`,
    schema: partnerLinkVisitResponseSchema,
    cache: "no-store",
  });

  return data;
}
