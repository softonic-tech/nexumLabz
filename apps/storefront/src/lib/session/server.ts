import { cookies } from "next/headers";
import {
  createCsrfToken,
  decodeSession,
  encodeSession,
  isSessionExpired,
  type SessionPayload,
} from "@nexum/session";
import {
  CSRF_COOKIE_NAME,
  clearedCookieAttributes,
  csrfCookieAttributes,
  secondsUntil,
  sessionCookieAttributes,
  sessionCookieName,
} from "./cookies";

/**
 * Server-side session access for the storefront.
 *
 * WHY THE STOREFRONT HAS A SESSION AT ALL. It talks to the API directly from the
 * browser everywhere else, and that stays true for the cart and the contact form
 * — the cart's `x-cart-token` and the API's per-socket throttle both depend on
 * it. But `POST /v1/auth/login` returns a token PAIR, and its own contract says
 * that pair "must never be forwarded to a browser". So the one thing the
 * storefront cannot do directly is sign in. These routes are the narrow
 * exception: tokens land here, in a sealed httpOnly cookie, and the browser
 * receives an opaque string it cannot read.
 *
 * This module reads SESSION_SECRET, so it must never reach a client bundle. The
 * `server-only` package is the usual guard but is not a workspace dependency;
 * the browser check below is the dependency-free equivalent and fails at import
 * time rather than shipping a secret.
 */
if (typeof window !== "undefined") {
  throw new Error(
    "apps/storefront/src/lib/session/server.ts was imported from client code — it reads SESSION_SECRET and must stay server-side.",
  );
}

/**
 * Read once, fail loudly. An unset secret must not degrade to "everyone is
 * anonymous": that is a sign-in page that silently never works.
 */
export function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret === undefined || secret.length < 32) {
    throw new Error(
      "SESSION_SECRET is missing or shorter than 32 characters — the storefront cannot seal a session without it.",
    );
  }
  return secret;
}

/** The smallest cookie-store surface this module needs, so it is unit-testable. */
export interface ReadonlyCookieStore {
  get(name: string): { value: string } | undefined;
}

/** Reads a session from an arbitrary cookie store. Pure w.r.t. Next's context. */
export async function readSessionFrom(
  store: ReadonlyCookieStore,
  secret: string = sessionSecret(),
  name: string = sessionCookieName(),
): Promise<SessionPayload | null> {
  const session = await decodeSession(store.get(name)?.value, secret);
  if (session === null) {
    return null;
  }
  // An expired refresh token is not a session, it is a corpse: returning it
  // would let a caller attempt an API request that is certain to 401.
  return isSessionExpired(session) ? null : session;
}

/**
 * The current request's session, or null when anonymous.
 *
 * NEVER THROWS ON A MISSING SECRET IN A RENDER PATH. The header calls this on
 * every page, including for anonymous visitors on a deployment that has not
 * configured sign-in yet. Treating "no secret" as "no session" here keeps the
 * store fully shoppable; the write path still throws, so a misconfiguration
 * cannot silently produce an unsealed cookie.
 */
export async function getSession(): Promise<SessionPayload | null> {
  const secret = process.env.SESSION_SECRET;
  if (secret === undefined || secret.length < 32) {
    return null;
  }
  return readSessionFrom(await cookies(), secret);
}

/**
 * Persists a session and rotates the CSRF token.
 *
 * The CSRF token is regenerated on every write: carrying one across a sign-in
 * would leave an attacker who planted a known token before authentication still
 * holding a valid one afterwards.
 *
 * The cookie's lifetime tracks the REFRESH token, not the access token — the
 * session lives as long as it can be rotated.
 */
export async function writeSession(payload: SessionPayload): Promise<void> {
  const store = await cookies();
  const maxAge = secondsUntil(payload.refreshTokenExpiresAt);

  store.set(sessionCookieName(), await encodeSession(payload, sessionSecret()), sessionCookieAttributes(maxAge));
  store.set(CSRF_COOKIE_NAME, createCsrfToken(), csrfCookieAttributes(maxAge));
}

/**
 * Deletes both cookies.
 *
 * Called on sign-out AND on any unrecoverable auth failure. Leaving a known-bad
 * session cookie in place is how a redirect loop starts.
 */
export async function clearSession(): Promise<void> {
  const store = await cookies();
  store.set(sessionCookieName(), "", clearedCookieAttributes(true));
  store.set(CSRF_COOKIE_NAME, "", clearedCookieAttributes(false));
}

/** The current CSRF token, for a server component rendering it into a form. */
export async function getCsrfToken(): Promise<string | null> {
  return (await cookies()).get(CSRF_COOKIE_NAME)?.value ?? null;
}

/**
 * Issues a CSRF token to an anonymous visitor.
 *
 * The double-submit check needs a cookie BEFORE the first sign-in POST, and an
 * anonymous visitor has never had a session write. Only legal in a route handler
 * or server action.
 */
export async function ensureCsrfToken(): Promise<string> {
  const store = await cookies();
  const existing = store.get(CSRF_COOKIE_NAME)?.value;
  if (existing !== undefined && existing !== "") {
    return existing;
  }
  const token = createCsrfToken();
  store.set(CSRF_COOKIE_NAME, token, csrfCookieAttributes(60 * 60 * 24));
  return token;
}
