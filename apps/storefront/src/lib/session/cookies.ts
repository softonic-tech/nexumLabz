import {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  clearedCookieAttributes as libCleared,
  csrfCookieAttributes as libCsrf,
  secondsUntil,
  sessionCookieAttributes as libSession,
  type CookieAttributes,
  type CookieScope,
} from "@nexum/session";

/**
 * The storefront's cookie vocabulary.
 *
 * THE NAME AND SECRET ARE DELIBERATELY THE DASHBOARD'S. That is the entire
 * single-sign-on mechanism: one sealed cookie, written by whichever app the
 * customer signed in through, decoded by both. An earlier revision of this file
 * used a distinct name and secret to avoid the two apps colliding in the shared
 * `localhost` cookie jar; that isolation is exactly what has to go for the store
 * and the account area to feel like one product.
 *
 * WHAT THAT IMPLIES, stated plainly because it is a security boundary being
 * widened on purpose:
 *  - The two apps share SESSION_SECRET, so either can mint a cookie the other
 *    trusts. They are both first-party and same-owner, so this is a real but
 *    accepted coupling — it is not a boundary between trust levels.
 *  - In production they are different subdomains, so the cookie needs
 *    SESSION_COOKIE_DOMAIN (`.nexumlabs.eu`) to be sent to both. That hands the
 *    session to EVERY host under that parent; see the note in @nexum/session.
 *  - Sign-out in either app clears the shared cookie and therefore ends the
 *    session in both. That is the intended behaviour of one session, not a bug.
 *
 * In development no domain is needed: the apps are ports on `localhost`, and
 * cookies are scoped by host and ignore the port.
 */

export { CSRF_COOKIE_NAME, CSRF_HEADER_NAME, secondsUntil, type CookieAttributes };

/** Matches the dashboard's own default, and its SESSION_COOKIE_NAME override. */
const DEFAULT_SESSION_COOKIE_NAME = "nexum_session";

export function sessionCookieName(): string {
  const configured = process.env.SESSION_COOKIE_NAME;
  return configured === undefined || configured.trim() === ""
    ? DEFAULT_SESSION_COOKIE_NAME
    : configured;
}

/**
 * Unset in development (host-only on `localhost`, already shared across ports).
 * `.nexumlabs.eu` in production, so `nexumlabs.eu` and `app.nexumlabs.eu` see
 * one session.
 */
function cookieScope(): CookieScope {
  const domain = process.env.SESSION_COOKIE_DOMAIN;
  return {
    secure: process.env.NODE_ENV === "production",
    ...(domain === undefined || domain.trim() === "" ? {} : { domain: domain.trim() }),
  };
}

export function sessionCookieAttributes(maxAgeSeconds: number): CookieAttributes {
  return libSession(maxAgeSeconds, cookieScope());
}

export function csrfCookieAttributes(maxAgeSeconds: number): CookieAttributes {
  return libCsrf(maxAgeSeconds, cookieScope());
}

export function clearedCookieAttributes(httpOnly: boolean): CookieAttributes {
  return libCleared(httpOnly, cookieScope());
}
