import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isMaintenanceModeOn, resetMaintenanceCacheForTests } from "@/lib/maintenance";

/**
 * The TTL cache `middleware.ts` polls on every request.
 *
 * What is worth pinning here is NOT "does it parse the response" — that is
 * `apiRequest`'s own job, covered elsewhere — it is the cache's OWN contract:
 * a fresh cache never touches the network, a stale one refreshes exactly
 * once even under concurrent callers, and a failed refresh degrades to the
 * last known value rather than throwing into `middleware.ts` (which has no
 * error boundary to catch it).
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fetchDouble(): ReturnType<typeof vi.fn<typeof fetch>> {
  return vi.fn<typeof fetch>();
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = "https://api.test";
  resetMaintenanceCacheForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isMaintenanceModeOn", () => {
  it("fetches the flag on a cold cache", async () => {
    const fetchMock = fetchDouble().mockResolvedValue(
      jsonResponse({ maintenanceMode: true }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(isMaintenanceModeOn(1_000)).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.test/v1/site-settings");
  });

  it("serves the cached value with NO fetch while the cache is fresh", async () => {
    const fetchMock = fetchDouble().mockResolvedValue(
      jsonResponse({ maintenanceMode: false }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await isMaintenanceModeOn(1_000);
    await isMaintenanceModeOn(1_500);
    await isMaintenanceModeOn(10_999);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refetches once the TTL has elapsed", async () => {
    const fetchMock = fetchDouble()
      .mockResolvedValueOnce(jsonResponse({ maintenanceMode: false }))
      .mockResolvedValueOnce(jsonResponse({ maintenanceMode: true }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(isMaintenanceModeOn(1_000)).resolves.toBe(false);
    // 10s TTL: 1_000 + 10_000 = 11_000 is the first stale instant.
    await expect(isMaintenanceModeOn(11_001)).resolves.toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("coalesces concurrent callers on a stale cache into ONE fetch", async () => {
    let resolveFetch: (response: Response) => void = () => undefined;
    const fetchMock = fetchDouble().mockImplementation(
      () => new Promise((resolve) => (resolveFetch = resolve)),
    );
    vi.stubGlobal("fetch", fetchMock);

    const calls = [isMaintenanceModeOn(1_000), isMaintenanceModeOn(1_000), isMaintenanceModeOn(1_000)];
    resolveFetch(jsonResponse({ maintenanceMode: true }));
    const results = await Promise.all(calls);

    expect(results).toEqual([true, true, true]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("fails open to false when the API is unreachable and there is no prior cache", async () => {
    vi.stubGlobal(
      "fetch",
      fetchDouble().mockRejectedValue(new TypeError("network error")),
    );

    await expect(isMaintenanceModeOn(1_000)).resolves.toBe(false);
  });

  it("fails open to the LAST KNOWN value, not false, once one exists", async () => {
    const fetchMock = fetchDouble()
      .mockResolvedValueOnce(jsonResponse({ maintenanceMode: true }))
      .mockRejectedValueOnce(new TypeError("network error"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(isMaintenanceModeOn(1_000)).resolves.toBe(true);
    await expect(isMaintenanceModeOn(11_001)).resolves.toBe(true);
  });

  it("does not retry-storm during a sustained outage — a failed fetch still advances the TTL window", async () => {
    const fetchMock = fetchDouble().mockRejectedValue(new TypeError("network error"));
    vi.stubGlobal("fetch", fetchMock);

    await isMaintenanceModeOn(1_000);
    await isMaintenanceModeOn(5_000);
    await isMaintenanceModeOn(10_000);

    // Only the first call (cold cache) actually fetched; the failure's
    // fetchedAt kept the next two inside its own TTL window.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("also fails open on a non-2xx response, not only a network error", async () => {
    vi.stubGlobal("fetch", fetchDouble().mockResolvedValue(jsonResponse({}, 500)));

    await expect(isMaintenanceModeOn(1_000)).resolves.toBe(false);
  });
});
