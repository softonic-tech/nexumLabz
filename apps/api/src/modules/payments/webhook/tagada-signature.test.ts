import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  isCanonicalTagadaSignature,
  signTagadaBody,
  verifyTagadaSignature,
} from "./tagada-signature";
import {
  TEST_TAGADA_WEBHOOK_SECRET,
  buildForgedTagadaEvent,
  buildSignedTagadaEvent,
  paymentSucceededEvent,
} from "./tagada-webhook.fakes";

/**
 * THE SECURITY BOUNDARY.
 *
 * `POST /webhooks/tagada` is `@Public()`. The signature check is the only thing standing
 * between the open internet and "mark any order PAID". Every case below is a way that
 * check could be wrong, and each one is a way real money is lost.
 */

const SECRET = TEST_TAGADA_WEBHOOK_SECRET;

describe("verifyTagadaSignature", () => {
  it("accepts a signature produced by the real signing scheme", () => {
    const signed = buildSignedTagadaEvent(paymentSucceededEvent());

    expect(verifyTagadaSignature(signed.rawBody, signed.signature, SECRET)).toBe(true);
  });

  it("matches the scheme TagadaPay documents — sha256=<lowercase hex hmac of the raw body>", () => {
    const rawBody = Buffer.from('{"type":"payment/succeeded"}', "utf8");
    const expected = `sha256=${createHmac("sha256", SECRET).update(rawBody).digest("hex")}`;

    expect(signTagadaBody(rawBody, SECRET)).toBe(expected);
    expect(verifyTagadaSignature(rawBody, expected, SECRET)).toBe(true);
  });

  it("rejects a forged signature — right scheme, wrong secret", () => {
    const forged = buildForgedTagadaEvent(paymentSucceededEvent());

    expect(verifyTagadaSignature(forged.rawBody, forged.signature, SECRET)).toBe(false);
  });

  it("rejects a body mutated by a single byte after signing", () => {
    const signed = buildSignedTagadaEvent(paymentSucceededEvent({ amount: 4999 }));

    // 4999 -> 4998. One character. The kind of edit that steals a cent, or a fortune.
    const tampered = Buffer.from(signed.payload.replace("4999", "4998"), "utf8");

    expect(tampered.equals(signed.rawBody)).toBe(false);
    expect(verifyTagadaSignature(tampered, signed.signature, SECRET)).toBe(false);
  });

  it("REJECTS a body that has been through JSON.parse -> JSON.stringify", () => {
    // THE DEFECT THIS WHOLE SUITE EXISTS TO CATCH.
    //
    // If the controller ever reads the parsed body and re-serialises it — because
    // `rawBody: true` was dropped from the bootstrap, or because someone "helpfully"
    // used `@Body()` — the bytes it hashes are NOT the bytes TagadaPay signed. Key order,
    // whitespace and number formatting all differ. Every real delivery would 400 while
    // every naive test still passed.
    const event = {
      type: "payment/succeeded",
      // Deliberately spaced and ordered so a round trip cannot reproduce it.
      amount: 4999,
      nested: { b: 1, a: 2 },
    };

    const rawBody = Buffer.from(`{ "type": "payment/succeeded",\n  "amount": 4999 }`, "utf8");
    const signature = signTagadaBody(rawBody, SECRET);

    expect(verifyTagadaSignature(rawBody, signature, SECRET)).toBe(true);

    const roundTripped = Buffer.from(
      JSON.stringify(JSON.parse(rawBody.toString("utf8"))),
      "utf8",
    );

    expect(roundTripped.equals(rawBody)).toBe(false);
    expect(verifyTagadaSignature(roundTripped, signature, SECRET)).toBe(false);

    // And the same in the other direction: a signature over re-serialised bytes does not
    // verify against the originals.
    const reSigned = signTagadaBody(
      Buffer.from(JSON.stringify(event), "utf8"),
      SECRET,
    );
    expect(verifyTagadaSignature(rawBody, reSigned, SECRET)).toBe(false);
  });

  it("rejects an absent header", () => {
    const signed = buildSignedTagadaEvent(paymentSucceededEvent());

    expect(verifyTagadaSignature(signed.rawBody, undefined, SECRET)).toBe(false);
    expect(verifyTagadaSignature(signed.rawBody, "", SECRET)).toBe(false);
  });

  it("rejects a header without the sha256= prefix", () => {
    const signed = buildSignedTagadaEvent(paymentSucceededEvent());
    const bare = signed.signature.slice("sha256=".length);

    expect(verifyTagadaSignature(signed.rawBody, bare, SECRET)).toBe(false);
    expect(verifyTagadaSignature(signed.rawBody, `sha1=${bare}`, SECRET)).toBe(false);
    // Case matters: the scheme label is a literal, not a hint.
    expect(verifyTagadaSignature(signed.rawBody, `SHA256=${bare}`, SECRET)).toBe(false);
  });

  it("rejects non-hex and wrong-length content WITHOUT throwing", () => {
    // `timingSafeEqual` throws on a length mismatch, and `Buffer.from(str, "hex")`
    // silently truncates at the first invalid pair — so a hostile header is exactly how
    // this function turns a clean `false` into a 500. The guard is load-bearing.
    const signed = buildSignedTagadaEvent(paymentSucceededEvent());

    const hostile = [
      "sha256=",
      "sha256=zz",
      "sha256=not-hex-at-all",
      "sha256=deadbeef",
      `sha256=${signed.signature.slice("sha256=".length)}00`,
      `sha256=${"f".repeat(63)}`,
      `sha256=${"f".repeat(1024)}`,
    ];

    for (const header of hostile) {
      expect(() => verifyTagadaSignature(signed.rawBody, header, SECRET)).not.toThrow();
      expect(verifyTagadaSignature(signed.rawBody, header, SECRET)).toBe(false);
    }
  });

  it("REJECTS a valid digest with trailing garbage — the header is canonical or nothing", () => {
    // `Buffer.from(str, "hex")` is a LENIENT decoder: it stops at the first
    // non-hex pair and returns what it already decoded. So a correct 64-char
    // digest followed by junk decodes to the correct 32 bytes and used to
    // VERIFY. No forgery — the caller must already hold a valid signature — but
    // one authentic delivery then has unboundedly many valid header strings, and
    // anything keying on the header (a WAF rule, an edge dedupe cache, a
    // log-based duplicate detector) is trivially evaded.
    const signed = buildSignedTagadaEvent(paymentSucceededEvent());
    const digest = signed.signature.slice("sha256=".length);

    expect(verifyTagadaSignature(signed.rawBody, signed.signature, SECRET)).toBe(true);

    for (const suffix of ["zz", "!!", " ", "\n", "gg", "=="]) {
      expect(verifyTagadaSignature(signed.rawBody, `sha256=${digest}${suffix}`, SECRET)).toBe(
        false,
      );
    }
  });

  it("REJECTS uppercase hex — one delivery, one spelling", () => {
    const signed = buildSignedTagadaEvent(paymentSucceededEvent());
    const digest = signed.signature.slice("sha256=".length);

    // Node's `digest("hex")` emits lowercase, as do Stripe, GitHub and Shopify.
    // Accepting the uppercase and mixed-case spellings of the same bytes gives
    // one delivery 2^64 valid headers for no benefit.
    expect(verifyTagadaSignature(signed.rawBody, `sha256=${digest.toUpperCase()}`, SECRET)).toBe(
      false,
    );
  });

  it("reports canonicality separately, so a rejection can be diagnosed", () => {
    const signed = buildSignedTagadaEvent(paymentSucceededEvent());
    const digest = signed.signature.slice("sha256=".length);

    expect(isCanonicalTagadaSignature(signed.signature)).toBe(true);
    expect(isCanonicalTagadaSignature(`sha256=${digest}zz`)).toBe(false);
    expect(isCanonicalTagadaSignature(`sha256=${digest.toUpperCase()}`)).toBe(false);
    expect(isCanonicalTagadaSignature(digest)).toBe(false);
    expect(isCanonicalTagadaSignature(undefined)).toBe(false);
  });

  it("rejects an empty secret against a real signature", () => {
    const signed = buildSignedTagadaEvent(paymentSucceededEvent());

    expect(verifyTagadaSignature(signed.rawBody, signed.signature, "")).toBe(false);
  });
});
