import { createHmac, timingSafeEqual } from "node:crypto";

const PREFIX = "sha256=";

/**
 * The ONE canonical spelling of a signature digest: exactly 64 lowercase hex
 * characters, nothing before, nothing after.
 *
 * WHY A REGEX AND NOT JUST `Buffer.from(header, "hex")`. `Buffer.from` is a
 * LENIENT decoder — it stops at the first character pair that is not hex and
 * silently returns whatever it managed to decode. So
 * `sha256=<64 good hex chars>zzzzz` decodes to the correct 32 bytes, passes the
 * length guard below, and verifies. So does an odd-length tail, and so does
 * UPPERCASE hex. There is no forgery in that — the caller must already hold a
 * valid signature for these exact bytes — but it means ONE authentic delivery
 * can be presented under unboundedly many distinct header strings. Anything
 * that ever keys on the header string (a WAF rule, an edge dedupe cache, a
 * log-based duplicate detector) is then trivially evaded, and we accept inputs
 * the vendor would never emit.
 *
 * LOWERCASE ONLY, deliberately. Node's `createHmac(...).digest("hex")` emits
 * lowercase, the SDK's own (unexported) CRM verifier is built on it, and every
 * mainstream webhook signer — Stripe, GitHub, Shopify — emits lowercase hex. If
 * a real TagadaPay delivery is ever rejected here, the log reason is
 * `canonical: false` while `length` is 64, which names the cause immediately;
 * relaxing this to `/^[0-9a-fA-F]{64}$/` is then a one-line change made on
 * evidence rather than on the assumption baked in by a lenient decoder.
 */
const CANONICAL_DIGEST = /^[0-9a-f]{64}$/;

/**
 * Is the digest portion of the header in canonical form?
 *
 * Exported so the controller can log WHY a signature was rejected without
 * re-deriving the rule. The response stays generic either way.
 */
export function isCanonicalTagadaSignature(
  signatureHeader: string | undefined,
): signatureHeader is string {
  return (
    signatureHeader !== undefined &&
    signatureHeader.startsWith(PREFIX) &&
    CANONICAL_DIGEST.test(signatureHeader.slice(PREFIX.length))
  );
}

/**
 * Verify a TagadaPay CRM webhook signature.
 *
 * WHY THIS IS OURS AND NOT THE SDK'S. The SDK ships exactly the right primitive —
 * `verifyCrmWebhookSignature` in `dist/utils/webhookVerification.js` — and does not
 * export it: it is absent from the root `index.d.ts`, absent from `utils/index.d.ts`, and
 * `package.json` declares no `./utils` subpath, so a deep import fails at runtime with
 * ERR_PACKAGE_PATH_NOT_EXPORTED. The only public path to it is
 * `tagada.webhooks.constructEvent`, which additionally does an unvalidated `JSON.parse`
 * into a caller-named generic — and because `T` is inferrable from the return position, a
 * fabricated interface is assigned from it with zero diagnostics. That is a rule-2
 * violation no lint rule can catch. This function is byte-for-byte equivalent to the
 * SDK's implementation and is covered by its own suite.
 *
 * Takes the RAW bytes deliberately. Tagada signs the exact byte sequence it sent; a
 * Buffer that has been through JSON.parse/JSON.stringify has different key order and
 * whitespace and will never verify. `tagada-signature.test.ts` asserts that directly —
 * it is the single most common webhook integration defect, and it is invisible until
 * production.
 */
export function verifyTagadaSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  // The header must be in the ONE spelling TagadaPay emits before a single byte of
  // it is decoded. Without this, `Buffer.from(..., "hex")` accepts trailing garbage,
  // odd lengths and uppercase, so one authentic delivery has unboundedly many valid
  // header strings — see CANONICAL_DIGEST.
  if (!isCanonicalTagadaSignature(signatureHeader)) {
    return false;
  }

  const provided = Buffer.from(signatureHeader.slice(PREFIX.length), "hex");
  const expected = createHmac("sha256", secret).update(rawBody).digest();

  // `timingSafeEqual` THROWS on a length mismatch. The canonical check above already
  // guarantees 32 decoded bytes, so this is now belt-and-braces rather than the only
  // thing standing between a hostile header and a 500 — and it stays, because a
  // future relaxation of the regex must not silently reintroduce the throw. Never
  // compare with `===`: string comparison short-circuits on the first differing byte
  // and leaks the prefix length through timing.
  if (provided.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(provided, expected);
}

/**
 * Sign a raw body exactly as TagadaPay does.
 *
 * Lives beside the verifier so the two can never drift: a test that builds a signature
 * with a different scheme than the verifier reads proves nothing. Used by the webhook
 * test suites and by the api-e2e dedupe spec.
 */
export function signTagadaBody(rawBody: Buffer, secret: string): string {
  return `${PREFIX}${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
}

export const TAGADA_SIGNATURE_HEADER = "x-tagadapay-signature";
