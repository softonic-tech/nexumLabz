import {
  contactRequestSchema,
  contactResponseSchema,
  type ContactResponse,
} from "@nexum/contracts";
import type { z } from "zod";

import { apiRequest } from "./http";

/**
 * The contact form's destination.
 *
 * IT POSTS TO THE API DIRECTLY, and the absence of a Next route handler in front
 * of it is the whole design decision.
 *
 * The storefront used to proxy this through `/api/contact`, which fanned out to
 * a WordPress mu-plugin endpoint. Reinstating that shape against our own API
 * would break rate limiting in a way that is invisible until it bites:
 * `apps/api/src/modules/auth/guards/rate-limit.guard.ts` derives the client IP
 * from `req.ip` / `socket.remoteAddress` and DELIBERATELY does not trust
 * `X-Forwarded-For` (a header any client can forge, which would make the limiter
 * bypassable by setting it). Behind a Next proxy every submission in the world
 * would therefore arrive from one address — the storefront container's — and
 * `THROTTLE_RULES.contact`, five submissions per fifteen minutes, would become a
 * SITE-WIDE limit. One bot would lock the contact form for every customer.
 *
 * Talking to the API from the browser is already how the cart and the checkout
 * work, and the API lists the storefront origin in `CORS_ALLOWED_ORIGINS`.
 */

/**
 * What a caller supplies. `locale` and `turnstileToken` have contract defaults,
 * so they are optional here — but see the note on `turnstileToken` below: the
 * default is an explicit `null`, not an absent key.
 */
export type ContactSubmission = z.input<typeof contactRequestSchema>;

/**
 * Submit the contact form.
 *
 * The body is validated by `contactRequestSchema` BEFORE the request leaves, so
 * an over-long message or a malformed address fails locally instead of spending
 * one of the caller's five rate-limited attempts to be told the same thing.
 *
 * `turnstileToken` is `.nullable().default(null)` in the contract rather than
 * optional, so parsing here turns an omitted key into an explicit `null` on the
 * wire. That distinction is deliberate: in a log, an absent captcha field is
 * indistinguishable from a client that forgot to send one, whereas `null` is a
 * client stating it has no token — something the server can act on.
 *
 * Throws `ApiError` on failure, like every other call in this client. The
 * interesting code is `RATE_LIMITED`; callers should say so rather than showing
 * a generic "try again", which invites the retry that is being throttled.
 */
export async function sendContactMessage(
  submission: ContactSubmission,
): Promise<ContactResponse> {
  const { data } = await apiRequest({
    method: "POST",
    path: "/contact",
    schema: contactResponseSchema,
    body: contactRequestSchema.parse(submission),
    // Never cached, and not merely because it is a POST: this is the one request
    // in the storefront that carries a customer's name, address of record and
    // free-text message.
    cache: "no-store",
  });

  return data;
}
