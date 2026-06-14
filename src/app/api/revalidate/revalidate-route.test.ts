import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));

import { revalidateTag } from "next/cache";
import { POST } from "@/app/api/revalidate/route";

describe("/api/revalidate", () => {
  beforeEach(() => {
    process.env.REVALIDATE_SECRET = "s3cret";
    vi.mocked(revalidateTag).mockClear();
  });

  it("401 with a wrong or missing secret", async () => {
    const bad = await POST(new NextRequest("http://localhost/api/revalidate?secret=wrong", { method: "POST" }));
    expect(bad.status).toBe(401);
    const missing = await POST(new NextRequest("http://localhost/api/revalidate", { method: "POST" }));
    expect(missing.status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("revalidates the products tag with the right secret", async () => {
    const res = await POST(new NextRequest("http://localhost/api/revalidate?secret=s3cret", { method: "POST" }));
    expect(res.status).toBe(200);
    expect(revalidateTag).toHaveBeenCalledWith("products");
  });
});
