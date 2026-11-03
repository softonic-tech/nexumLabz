import { describe, expect, it } from "vitest";
import { GET } from "./route";

// That `/api` is outside the middleware (and so outside the maintenance gate)
// is pinned by middleware.test.ts's matcher regression test.
describe("GET /api/health", () => {
  it("answers 200, uncached, without calling anything", async () => {
    const response = GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
