import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));

import { revalidateTag } from "next/cache";
import { POST } from "@/app/api/revalidate/route";

const SECRET = "s3cret";
const SIGNATURE_HEADER = "x-nexum-revalidate-signature";

/** Sign a raw body exactly as a legitimate caller (the API) would. */
function sign(body: string): string {
  return createHmac("sha256", SECRET).update(body).digest("hex");
}

function post(body: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("http://localhost/api/revalidate", {
    method: "POST",
    body: body.length > 0 ? body : undefined,
    headers,
  });
}

describe("/api/revalidate", () => {
  beforeEach(() => {
    process.env.REVALIDATE_SECRET = SECRET;
    vi.mocked(revalidateTag).mockClear();
  });

  it("401 with a missing signature header", async () => {
    const res = await POST(post(""));
    expect(res.status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("401 with a wrong signature", async () => {
    const res = await POST(post("", { [SIGNATURE_HEADER]: sign("different-body") }));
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

  it("revalidates the products tag with a valid signature over an empty body", async () => {
    const res = await POST(post("", { [SIGNATURE_HEADER]: sign("") }));
    expect(res.status).toBe(200);
    expect(revalidateTag).toHaveBeenCalledWith("products");
  });

  it("revalidates the tags named in a signed body", async () => {
    const body = JSON.stringify({ tags: ["products", "categories"] });
    const res = await POST(post(body, { [SIGNATURE_HEADER]: sign(body) }));
    expect(res.status).toBe(200);
    expect(revalidateTag).toHaveBeenCalledWith("products");
    expect(revalidateTag).toHaveBeenCalledWith("categories");
  });

  it("rejects a body whose signature does not cover it (tamper)", async () => {
    const signedBody = JSON.stringify({ tags: ["products"] });
    const tamperedBody = JSON.stringify({ tags: ["everything"] });
    const res = await POST(post(tamperedBody, { [SIGNATURE_HEADER]: sign(signedBody) }));
    expect(res.status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("503 when no secret is configured", async () => {
    delete process.env.REVALIDATE_SECRET;
    const res = await POST(post("", { [SIGNATURE_HEADER]: sign("") }));
    expect(res.status).toBe(503);
  });
});
