import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  REVALIDATE_SIGNATURE_HEADER,
  REVALIDATE_TAG_BLOG,
  REVALIDATE_TAG_CATEGORIES,
  REVALIDATE_TAG_PRODUCTS,
} from "@nexum/contracts";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));

import { revalidateTag } from "next/cache";
import { POST } from "@/app/api/revalidate/route";

const SECRET = "s3cret";

/**
 * Sign a raw body exactly as the only legitimate caller does.
 *
 * This mirrors `HttpRevalidationClient.revalidate` in
 * `apps/api/src/modules/revalidation`: HMAC-SHA256, hex, over the EXACT string
 * that is then transmitted — never a second serialisation of the same object.
 */
function sign(body: string): string {
  return createHmac("sha256", SECRET).update(body).digest("hex");
}

function post(body: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("http://localhost/api/revalidate", {
    method: "POST",
    // A conditional SPREAD, not `body: undefined`. Under
    // `exactOptionalPropertyTypes` those are different types, and at runtime
    // `fetch`-style inits read `body` by PRESENCE — an explicit `undefined` is
    // still a body key.
    ...(body.length > 0 ? { body } : {}),
    headers,
  });
}

describe("/api/revalidate", () => {
  beforeEach(() => {
    process.env.REVALIDATE_SIGNING_SECRET = SECRET;
    vi.mocked(revalidateTag).mockClear();
  });

  afterEach(() => {
    delete process.env.REVALIDATE_SIGNING_SECRET;
  });

  it("401 with a missing signature header", async () => {
    const res = await POST(post(JSON.stringify({ tags: [REVALIDATE_TAG_PRODUCTS] })));
    expect(res.status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("401 with a wrong signature", async () => {
    const body = JSON.stringify({ tags: [REVALIDATE_TAG_PRODUCTS] });
    const res = await POST(post(body, { [REVALIDATE_SIGNATURE_HEADER]: sign("different-body") }));
    expect(res.status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("ignores a query-string secret entirely (the old, leaky auth path is gone)", async () => {
    const res = await POST(
      new NextRequest("http://localhost/api/revalidate?secret=s3cret", { method: "POST" }),
    );
    expect(res.status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("revalidates the tags named in a signed body", async () => {
    const body = JSON.stringify({
      tags: [REVALIDATE_TAG_PRODUCTS, REVALIDATE_TAG_CATEGORIES],
    });
    const res = await POST(post(body, { [REVALIDATE_SIGNATURE_HEADER]: sign(body) }));
    expect(res.status).toBe(200);
    expect(revalidateTag).toHaveBeenCalledWith(REVALIDATE_TAG_PRODUCTS);
    expect(revalidateTag).toHaveBeenCalledWith(REVALIDATE_TAG_CATEGORIES);
  });

  it("revalidates the blog tag the API enqueues on every blog publish/edit/delete", async () => {
    const body = JSON.stringify({ tags: [REVALIDATE_TAG_BLOG] });
    const res = await POST(post(body, { [REVALIDATE_SIGNATURE_HEADER]: sign(body) }));
    expect(res.status).toBe(200);
    expect(revalidateTag).toHaveBeenCalledWith("blog");
  });

  it("accepts the exact bytes HttpRevalidationClient sends", async () => {
    // The API builds the body as `JSON.stringify({ tags })` and signs that same
    // string. Reproducing the construction here — rather than a hand-written
    // literal — is what makes this a contract test and not a restatement of the
    // handler.
    const tags: readonly string[] = [REVALIDATE_TAG_PRODUCTS];
    const body = JSON.stringify({ tags });
    const res = await POST(post(body, { [REVALIDATE_SIGNATURE_HEADER]: sign(body) }));
    expect(res.status).toBe(200);
    expect(revalidateTag).toHaveBeenCalledWith(REVALIDATE_TAG_PRODUCTS);
  });

  it("rejects a body whose signature does not cover it (tamper)", async () => {
    const signedBody = JSON.stringify({ tags: [REVALIDATE_TAG_PRODUCTS] });
    const tamperedBody = JSON.stringify({ tags: ["everything"] });
    const res = await POST(
      post(tamperedBody, { [REVALIDATE_SIGNATURE_HEADER]: sign(signedBody) }),
    );
    expect(res.status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("400s a signed but empty body — a purge is never the default", async () => {
    // The route's only caller always sends `{"tags":[…]}`. An endpoint that
    // purges a cache when asked nothing at all is one truncated request away
    // from doing it by accident, so there is no default tag.
    const res = await POST(post("", { [REVALIDATE_SIGNATURE_HEADER]: sign("") }));
    expect(res.status).toBe(400);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("400s a signed body carrying an unrecognised key (the schema is .strict())", async () => {
    const body = JSON.stringify({ tags: [REVALIDATE_TAG_PRODUCTS], paths: ["/"] });
    const res = await POST(post(body, { [REVALIDATE_SIGNATURE_HEADER]: sign(body) }));
    expect(res.status).toBe(400);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("400s a signed body that is not JSON", async () => {
    const body = "not json";
    const res = await POST(post(body, { [REVALIDATE_SIGNATURE_HEADER]: sign(body) }));
    expect(res.status).toBe(400);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("503 when no secret is configured", async () => {
    delete process.env.REVALIDATE_SIGNING_SECRET;
    const body = JSON.stringify({ tags: [REVALIDATE_TAG_PRODUCTS] });
    const res = await POST(post(body, { [REVALIDATE_SIGNATURE_HEADER]: sign(body) }));
    expect(res.status).toBe(503);
  });

  it("still 503s when only the retired REVALIDATE_SECRET name is set", async () => {
    // A deploy that carried the old variable forward must fail closed and be
    // noticed, not authenticate against a secret the API never signs with.
    delete process.env.REVALIDATE_SIGNING_SECRET;
    process.env.REVALIDATE_SECRET = SECRET;
    try {
      const body = JSON.stringify({ tags: [REVALIDATE_TAG_PRODUCTS] });
      const res = await POST(post(body, { [REVALIDATE_SIGNATURE_HEADER]: sign(body) }));
      expect(res.status).toBe(503);
    } finally {
      delete process.env.REVALIDATE_SECRET;
    }
  });
});
