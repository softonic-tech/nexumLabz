import createMiddleware from "next-intl/middleware";
import type { NextRequest } from "next/server";
import { CSRF_COOKIE_NAME, createCsrfToken } from "@nexum/session";
import { routing } from "./i18n/routing";
import { csrfCookieAttributes } from "./lib/session/cookies";

const intlMiddleware = createMiddleware(routing);

/** A day is ample: the token is rotated on every session write regardless. */
const CSRF_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24;

/**
 * Locale routing, plus issuing the double-submit CSRF token.
 *
 * WHY THE TOKEN IS MINTED HERE. The sign-in form posts to `/api/auth/login`,
 * which refuses a request whose `x-csrf-token` header does not match the
 * `nexum_csrf` cookie. An anonymous visitor has never had a session written, so
 * without this they would arrive at the form holding no cookie and every first
 * sign-in attempt would be rejected. A server COMPONENT cannot set a cookie in
 * Next 15 — only a route handler, a server action or middleware can — so this is
 * the only place in a page render that can establish it.
 *
 * It is issued to everyone, not just visitors heading for the sign-in page: the
 * token is not a credential and identifies nobody. It is a value the browser
 * must be able to echo back, and an attacker's page can cause the cookie to be
 * SENT cross-origin but cannot read it to build the matching header.
 *
 * The matcher below excludes `/api`, so this never runs on the route handlers
 * themselves — they READ the cookie this sets on the preceding page load.
 */
export default function middleware(request: NextRequest) {
  const response = intlMiddleware(request);

  if (request.cookies.get(CSRF_COOKIE_NAME) === undefined) {
    response.cookies.set(
      CSRF_COOKIE_NAME,
      createCsrfToken(),
      csrfCookieAttributes(CSRF_COOKIE_MAX_AGE_SECONDS),
    );
  }

  return response;
}

export const config = { matcher: "/((?!api|_next|_vercel|.*\\..*).*)" };
