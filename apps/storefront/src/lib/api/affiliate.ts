import {
  affiliateApplicationSchema,
  affiliateApplicationResponseSchema,
  type AffiliateApplicationResponse,
} from "@nexum/contracts";
import type { z } from "zod";

import { apiRequest } from "./http";

/**
 * The affiliate application form's destination — §5 of
 * `docs/superpowers/specs/2026-09-15-storefront-admin-expansion.md`.
 *
 * POSTS TO THE API DIRECTLY, same reasoning `sendContactMessage` in
 * `./contact.ts` gives for its own identical choice: a Next proxy in front
 * of this would collapse every applicant in the world onto the storefront
 * container's one IP address as far as the API's rate limiter can tell
 * (`THROTTLE_RULES.affiliateApply` derives its key from the SOCKET address,
 * deliberately not `X-Forwarded-For`), turning a per-client budget into a
 * site-wide one that a single bot exhausts for everybody.
 */

/**
 * What a caller supplies. `locale` and `turnstileToken` have contract
 * defaults, so they are optional here — same shape `ContactSubmission` uses
 * for the identical two fields.
 */
export type AffiliateApplicationSubmission = z.input<typeof affiliateApplicationSchema>;

/**
 * Submit an affiliate application.
 *
 * Validated by `affiliateApplicationSchema` BEFORE the request leaves, so a
 * malformed submission fails locally instead of spending one of the
 * caller's five rate-limited attempts. `turnstileToken` round-trips through
 * `.nullable().default(null)` the same way `sendContactMessage` documents
 * for its own — an omitted key becomes an explicit `null` on the wire.
 *
 * Throws `ApiError` on failure, like every other call in this client.
 */
export async function submitAffiliateApplication(
  submission: AffiliateApplicationSubmission,
): Promise<AffiliateApplicationResponse> {
  const { data } = await apiRequest({
    method: "POST",
    path: "/affiliates/apply",
    schema: affiliateApplicationResponseSchema,
    body: affiliateApplicationSchema.parse(submission),
    // Never cached — this is the one request on this page that carries an
    // applicant's name, country, social handle and email address.
    cache: "no-store",
  });

  return data;
}
