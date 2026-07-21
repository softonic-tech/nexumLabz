import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

/**
 * Request boundary schema. `NextRequest.json()` is typed `any`, so the body is
 * parsed here rather than read field-by-field off an untyped value: the trimmed,
 * non-empty `{ name, email, message }` the handler forwards is a fact about the
 * request, not an assumption. Semantics match the previous typeof-guards exactly
 * (each field required and non-empty after trimming), now expressed once.
 */
const contactSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().min(1),
  message: z.string().trim().min(1),
  // Cloudflare Turnstile token. Optional in the schema so the form keeps working
  // before a site key is provisioned; it is REQUIRED at runtime only when a
  // secret key is configured (see `verifyTurnstile`).
  turnstileToken: z.string().optional(),
});

/** Cloudflare's siteverify verdict — parsed, never cast off an untyped body. */
const siteverifySchema = z.object({ success: z.boolean() }).passthrough();

/**
 * Bot protection via Cloudflare Turnstile.
 *
 * Config-gated: with `TURNSTILE_SECRET_KEY` unset the check is skipped, so dev
 * and the current unprovisioned deploy keep working. Once the secret is set, a
 * request with no or an invalid token is rejected. The paired client widget
 * (`TurnstileWidget`) only renders when the public site key is set, so the two
 * turn on together. Any transport failure counts as a FAILED verification —
 * fail closed, never open.
 */
async function verifyTurnstile(token: string | undefined, ip: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (secret === undefined || secret.length === 0) {
    return true;
  }
  if (token === undefined || token.length === 0) {
    return false;
  }
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token, remoteip: ip }),
      cache: "no-store",
    });
    if (!res.ok) {
      return false;
    }
    const raw: unknown = await res.json().catch(() => null);
    const parsed = siteverifySchema.safeParse(raw);
    return parsed.success && parsed.data.success;
  } catch {
    return false;
  }
}

/**
 * Interim rate limit for the public contact endpoint.
 *
 * The endpoint is unauthenticated and fans out to WordPress (which then sends
 * mail), so with no throttle it is a spam relay and an amplification vector. A
 * fixed-window counter keyed by client IP caps that.
 *
 * LIMITATION, stated plainly: this counter lives in one process's memory, so on
 * a horizontally-scaled / serverless deployment each instance limits
 * independently and the effective ceiling is `limit × instances`. It is a
 * meaningful first line, not the durable control. The durable control is the
 * API's Postgres-backed throttler (spec §5) once the storefront is cut over to
 * the new API; until then this closes the "no throttle at all" gap.
 */
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 8;

interface RateWindow {
  count: number;
  resetAt: number;
}

const hits = new Map<string, RateWindow>();

function clientKey(request: NextRequest): string {
  // `x-forwarded-for` is a comma-separated chain; the first hop is the client.
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  if (first !== undefined && first.length > 0) {
    return first;
  }
  return request.headers.get("x-real-ip")?.trim() ?? "unknown";
}

/** True when the caller is over budget for the current window. */
function isRateLimited(key: string, now: number): boolean {
  const existing = hits.get(key);
  if (existing === undefined || now >= existing.resetAt) {
    hits.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  existing.count += 1;
  return existing.count > RATE_LIMIT_MAX;
}

export async function POST(request: NextRequest) {
  const clientIp = clientKey(request);

  // Throttle BEFORE parsing so a flood cannot even reach the JSON parser or WP.
  if (isRateLimited(clientIp, Date.now())) {
    return NextResponse.json(
      { error: "Too many messages. Please wait a minute and try again." },
      { status: 429, headers: { "Retry-After": String(RATE_LIMIT_WINDOW_MS / 1000) } },
    );
  }

  const raw: unknown = await request.json().catch(() => null);
  const parsed = contactSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Name, email, and message are required." }, { status: 400 });
  }
  const { name, email, message, turnstileToken } = parsed.data;

  // Bot check AFTER validation (a malformed request is rejected more cheaply)
  // but BEFORE fanning out to WordPress.
  if (!(await verifyTurnstile(turnstileToken, clientIp))) {
    return NextResponse.json(
      { error: "Could not verify you are human. Please try again." },
      { status: 403 },
    );
  }

  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_WP_URL}/wp-json/nexum/v1/contact`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, message }),
      cache: "no-store",
    });
    if (!res.ok) {
      return NextResponse.json({ error: "Could not send your message. Please try again." }, { status: 502 });
    }
  } catch {
    return NextResponse.json({ error: "Could not send your message. Please try again." }, { status: 502 });
  }
  return NextResponse.json({ sent: true });
}
