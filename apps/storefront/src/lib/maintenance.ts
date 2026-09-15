import { siteSettingsSchema } from "@nexum/contracts";
import { apiRequest } from "./api/http";

/**
 * Whether the storefront is in maintenance mode, polled from the API and
 * cached in memory for `middleware.ts` — see §2 of
 * `docs/superpowers/specs/2026-09-15-storefront-admin-expansion.md`.
 *
 * WHY A MODULE-SCOPED IN-MEMORY CACHE, RATHER THAN NEXT'S DATA CACHE. This
 * deployment is self-hosted (`next start` in one long-running container, per
 * `next.config.ts`'s `output: "standalone"`), not Vercel's distributed edge
 * network — so middleware here runs as part of ONE Node process, and a plain
 * module-level variable is exactly as consistent as a request-scoped cache
 * would be, with none of the ceremony `fetch`'s `next: { tags, revalidate }`
 * option carries (that option is designed for React Server Component
 * rendering and purged by `/api/revalidate`'s `revalidateTag` — a mechanism
 * this flag's one reader, middleware, does not participate in at all).
 *
 * WHY A SHORT TTL AND NOT A FETCH PER REQUEST. The spec's own question:
 * "how does middleware learn about it without adding real latency to every
 * request?" On the common path (cache fresh) this never touches the network —
 * one `Date.now()` comparison. Only once per `MAINTENANCE_CACHE_TTL_MS` does
 * ONE request pay the cost of a real fetch; every other request in that
 * window reads the cached value. `MAINTENANCE_CACHE_TTL_MS` is deliberately
 * short enough that flipping the admin toggle feels close to immediate.
 *
 * WHY FAIL OPEN. If the API cannot be reached, this returns the last known
 * value (or `false` if there has never been one) rather than throwing or
 * blocking. A maintenance CHECK that can itself take the storefront down is
 * strictly worse than the outage it exists to guard against: the API being
 * briefly unreachable is already its own incident, and compounding it by
 * showing every shopper a 503 makes the blast radius bigger, not smaller,
 * with no operator benefit — nobody is being protected from anything by that
 * failure mode. A short per-fetch timeout (`MAINTENANCE_FETCH_TIMEOUT_MS`)
 * keeps a hung API from stalling the request that triggered the refetch.
 *
 * WHY A FAILED FETCH STILL ADVANCES `fetchedAt`. Leaving it untouched would
 * make EVERY request during a sustained outage retry the fetch (and pay its
 * timeout) — the opposite of what a cache is for, and exactly the added
 * latency this module exists to avoid. Advancing it bounds the cost to at
 * most one slow request per TTL window even while the API stays down.
 */

const MAINTENANCE_CACHE_TTL_MS = 10_000;
const MAINTENANCE_FETCH_TIMEOUT_MS = 1_500;

interface MaintenanceCache {
  readonly value: boolean;
  readonly fetchedAt: number;
}

let cache: MaintenanceCache | null = null;
let inFlight: Promise<boolean> | null = null;

/**
 * True when the storefront should show non-privileged visitors the
 * maintenance page.
 *
 * `now` is a parameter, not `Date.now()` called internally, so the TTL logic
 * is testable without faking the system clock.
 */
export async function isMaintenanceModeOn(now: number = Date.now()): Promise<boolean> {
  if (cache !== null && now - cache.fetchedAt < MAINTENANCE_CACHE_TTL_MS) {
    return cache.value;
  }

  // Coalesce concurrent stale-cache callers into ONE outbound fetch. Without
  // this, a burst of simultaneous requests arriving right as the cache goes
  // stale would each fire their own fetch to the API — real, on a
  // self-hosted single process where requests genuinely overlap.
  if (inFlight !== null) {
    return inFlight;
  }

  inFlight = refresh(now).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function refresh(now: number): Promise<boolean> {
  try {
    const response = await apiRequest({
      path: "/site-settings",
      schema: siteSettingsSchema,
      signal: AbortSignal.timeout(MAINTENANCE_FETCH_TIMEOUT_MS),
    });
    cache = { value: response.data.maintenanceMode, fetchedAt: now };
    return response.data.maintenanceMode;
  } catch {
    const fallback = cache?.value ?? false;
    cache = { value: fallback, fetchedAt: now };
    return fallback;
  }
}

/** Test-only: `middleware.test.ts` and `maintenance.test.ts` need a clean slate per case. */
export function resetMaintenanceCacheForTests(): void {
  cache = null;
  inFlight = null;
}
