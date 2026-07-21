import { isProduction, serverEnv } from "../env";
import { CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from "../security/constants";

/**
 * Cookie names and attributes — declared ONCE.
 *
 * Every place that sets or clears these must use these builders. A `Set-Cookie`
 * written by hand with a different `Path` does not overwrite the original, it
 * creates a second cookie with the same name; the browser then sends both and
 * whichever wins is unspecified. That failure looks like "sign-out sometimes
 * doesn't work" and is miserable to diagnose.
 */

export function sessionCookieName(): string {
  return serverEnv().SESSION_COOKIE_NAME;
}

/**
 * The double-submit CSRF cookie (spec §8).
 *
 * Deliberately NOT httpOnly: client JavaScript must read it to echo the value
 * into the `X-CSRF-Token` header. That is the entire mechanism — an attacker's
 * page can cause the cookie to be SENT cross-origin but cannot read it to
 * construct the matching header.
 *
 * Re-exported from `../security/constants` so server code has one import for
 * the whole cookie vocabulary, while client code can import the names alone
 * without pulling `serverEnv()` into the browser bundle.
 */
export { CSRF_COOKIE_NAME, CSRF_HEADER_NAME };

/** Minimal structural shape of what Next's cookie stores accept. */
export interface CookieAttributes {
  readonly httpOnly: boolean;
  readonly secure: boolean;
  readonly sameSite: "lax";
  readonly path: string;
  readonly maxAge: number;
}

/**
 * SameSite=Lax rather than Strict: the email-verification and password-reset
 * links are top-level cross-site navigations, and Strict would withhold the
 * cookie on exactly those, so a verified user would land on the dashboard
 * looking signed out. Lax still blocks the cross-site POST that CSRF needs,
 * and the double-submit token covers the remainder.
 */
export function sessionCookieAttributes(maxAgeSeconds: number): CookieAttributes {
  return {
    httpOnly: true,
    secure: isProduction(),
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export function csrfCookieAttributes(maxAgeSeconds: number): CookieAttributes {
  return {
    httpOnly: false,
    secure: isProduction(),
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

/**
 * Attributes that delete a cookie.
 *
 * `maxAge: 0` with the SAME path and security attributes as the original — a
 * mismatch here silently leaves the cookie in place, which on a shared computer
 * means the next person is still signed in.
 */
export function clearedCookieAttributes(httpOnly: boolean): CookieAttributes {
  return {
    httpOnly,
    secure: isProduction(),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  };
}

/** Seconds until `isoTimestamp`, floored at zero. */
export function secondsUntil(isoTimestamp: string, now: Date = new Date()): number {
  return Math.max(0, Math.floor((Date.parse(isoTimestamp) - now.getTime()) / 1000));
}
