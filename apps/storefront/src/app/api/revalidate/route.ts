import { createHmac, timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

/**
 * Cache revalidation, authenticated by a SIGNED HEADER — never a query string.
 *
 * The previous `?secret=` design leaked the shared secret into three places that
 * routinely persist plaintext URLs: web-server access logs, upstream proxy logs,
 * and the `Referer` header of any request the page subsequently makes. A secret
 * that shows up in a log is a secret that has to be rotated. Moving it into a
 * header keeps it out of all three, and using an HMAC over the request body
 * (rather than the raw secret) means the secret itself is never transmitted at
 * all — only proof of possession, bound to this exact payload.
 *
 * The comparison is CONSTANT-TIME (`crypto.timingSafeEqual`). A plain `!==`
 * short-circuits on the first differing byte, and the timing of that
 * short-circuit is a side channel an attacker can use to recover the expected
 * value one byte at a time.
 */

/** Hex HMAC-SHA256 of the raw request body, keyed by the shared secret. */
const SIGNATURE_HEADER = "x-nexum-revalidate-signature";

/** Tags the caller may ask to revalidate. Bounded so one call cannot fan out unboundedly. */
const bodySchema = z
  .object({ tags: z.array(z.string().min(1).max(128)).min(1).max(50) })
  .strict();

/** Backwards-compatible default: an empty body revalidates the product catalog. */
const DEFAULT_TAGS: readonly string[] = ["products"];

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
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret) {
    // Fail closed rather than treating an unconfigured secret as "no auth needed".
    return NextResponse.json({ error: "Revalidation is not configured." }, { status: 503 });
  }

  const provided = request.headers.get(SIGNATURE_HEADER);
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

  let tags: readonly string[] = DEFAULT_TAGS;
  if (raw.length > 0) {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return NextResponse.json({ error: "Malformed request body." }, { status: 400 });
    }
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid tags." }, { status: 400 });
    }
    tags = parsed.data.tags;
  }

  for (const tag of tags) {
    revalidateTag(tag);
  }

  return NextResponse.json({ revalidated: true, tags });
}
