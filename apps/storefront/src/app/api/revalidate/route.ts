import { createHmac, timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import {
  REVALIDATE_SIGNATURE_HEADER,
  revalidateRequestSchema,
} from "@nexum/contracts";

/**
 * On-demand cache invalidation, called by the platform API.
 *
 * WHO CALLS THIS. Exactly one caller: `RevalidationOutboxHandler` in
 * `apps/api/src/modules/revalidation`, which enqueues a `storefront.revalidate`
 * outbox row on every catalog mutation and delivers it through
 * `HttpRevalidationClient`.
 *
 * THE MECHANISM is an HMAC-SHA256 over the RAW BODY, carried in a header — never
 * a `?secret=` query parameter. A secret in a URL lands in access logs, in
 * `Referer`, and in every proxy's request line, so it has to be rotated the
 * moment it is used. An HMAC transmits proof of possession bound to this exact
 * payload, and never the secret itself.
 *
 * THREE PLACES THE TWO SIDES COULD SILENTLY DISAGREE, and how each is closed:
 *
 *  1. THE HEADER NAME and THE BODY SCHEMA now come from `@nexum/contracts`
 *     (`REVALIDATE_SIGNATURE_HEADER`, `revalidateRequestSchema`) instead of
 *     being re-declared here. The signer and the verifier of a signature must
 *     agree byte for byte; two hand-written copies of the same shape is exactly
 *     how a signature ends up covering bytes that no longer parse.
 *  2. THE SECRET is read from `REVALIDATE_SIGNING_SECRET` — ONE name, the one
 *     `libs/config` validates (min 32 chars, fail-fast on boot) and the one the
 *     API's `RevalidationModule` signs with. Do not introduce a second name for
 *     it: a shared secret with two names is a shared secret that will eventually
 *     be set in only one place.
 *  3. A BODY IS REQUIRED. `HttpRevalidationClient` always sends `{"tags":[…]}`,
 *     so there is no caller for a defaulted tag — and an endpoint that purges a
 *     cache when asked nothing at all is one truncated request away from doing
 *     it by accident.
 *
 * The signature comparison is CONSTANT-TIME (`crypto.timingSafeEqual`). A plain
 * `!==` short-circuits on the first differing byte, and the timing of that
 * short-circuit is a side channel an attacker can use to recover the expected
 * value one byte at a time.
 */

/**
 * Constant-time string comparison. Length is compared first — that alone is not
 * a meaningful side channel here (the signature length is fixed and public) —
 * and only equal-length buffers reach `timingSafeEqual`, which requires them.
 */
function signaturesMatch(provided: string, expected: string): boolean {
  const providedBytes = Buffer.from(provided, "utf8");
  const expectedBytes = Buffer.from(expected, "utf8");
  if (providedBytes.length !== expectedBytes.length) {
    return false;
  }
  return timingSafeEqual(providedBytes, expectedBytes);
}

export async function POST(request: NextRequest) {
  const secret = process.env.REVALIDATE_SIGNING_SECRET;
  if (!secret) {
    // Fail closed rather than treating an unconfigured secret as "no auth needed".
    return NextResponse.json({ error: "Revalidation is not configured." }, { status: 503 });
  }

  const provided = request.headers.get(REVALIDATE_SIGNATURE_HEADER);
  if (!provided) {
    return NextResponse.json({ error: "Missing signature." }, { status: 401 });
  }

  // The signature covers the EXACT bytes received, so read the raw body once and
  // verify before parsing — an unauthenticated caller must not reach the JSON
  // parser, let alone the cache.
  const raw = await request.text();
  const expected = createHmac("sha256", secret).update(raw).digest("hex");

  if (!signaturesMatch(provided, expected)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Malformed request body." }, { status: 400 });
  }

  // `.strict()` in the contract, so a caller that invents a key is rejected
  // rather than having it dropped: an unrecognised field in a signed payload
  // means the two sides disagree about the message, and that is worth a 400.
  const parsed = revalidateRequestSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid tags." }, { status: 400 });
  }
  const { tags } = parsed.data;

  for (const tag of tags) {
    revalidateTag(tag);
  }

  return NextResponse.json({ revalidated: true, tags });
}
