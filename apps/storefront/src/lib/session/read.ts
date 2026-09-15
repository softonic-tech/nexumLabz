import { decodeSession, isSessionExpired, type SessionPayload } from "@nexum/session";
import { sessionCookieName } from "./cookies";

/**
 * The Edge-safe subset of session reading, split out of `server.ts`.
 *
 * `server.ts` imports `next/headers`' `cookies()`, which is scoped to the
 * Server Components / Route Handlers request context and is not available in
 * Next's middleware — Next runs `src/middleware.ts` on the Edge runtime,
 * where that module cannot even be resolved. `middleware.ts` needs exactly
 * `sessionSecret` and `readSessionFrom` and nothing else `server.ts` exports,
 * so this file carries the two functions both sides share; `server.ts`
 * re-exports them for its own (unchanged) callers.
 *
 * Both functions here are pure w.r.t. Next's request context — `decodeSession`
 * is `crypto.subtle`-only (see `libs/session/src/seal.ts`'s own header
 * comment), so this module has no Node-only dependency anywhere in it.
 */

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

/**
 * Reads a session from an arbitrary cookie store.
 *
 * `store` accepts `next/server`'s `NextRequest.cookies` just as readily as
 * `next/headers`' async cookie jar — both implement `get(name)` returning
 * `{ value }` or `undefined` — which is what lets `middleware.ts` call this
 * directly on `request.cookies`.
 */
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
