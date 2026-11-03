/**
 * `GET /api/health` — the container's liveness probe, and nothing else.
 *
 * WHY IT EXISTS (incident, 2026-11-03): the Dockerfile HEALTHCHECK fetched `/`.
 * With maintenance mode ON, the middleware answers `/` with the 503 maintenance
 * page — correctly — so every probe failed, the orchestrator replaced the
 * container every minute or two, and visitors got a 502 instead of the
 * maintenance page. Maintenance mode was a full outage.
 *
 * `/api` is outside the middleware's matcher, so this route never meets the
 * maintenance gate, and it deliberately calls NOTHING (no API, no database):
 * it answers "this Next server is up", which is the question the orchestrator
 * asks. Whether the API is healthy is the API's own probe.
 */
export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json({ status: "ok" }, { headers: { "cache-control": "no-store" } });
}
