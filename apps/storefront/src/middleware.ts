import createMiddleware from "next-intl/middleware";
import { NextRequest, NextResponse } from "next/server";
import { CSRF_COOKIE_NAME, createCsrfToken, isPrivileged } from "@nexum/session";
import { DEFAULT_STOREFRONT_LOCALE, STOREFRONT_LOCALES } from "@nexum/i18n";
import type { Locale } from "@nexum/contracts";
import { routing } from "./i18n/routing";
import { csrfCookieAttributes, sessionCookieName } from "./lib/session/cookies";
import { readSessionFrom, sessionSecret } from "./lib/session/read";
import { isMaintenanceModeOn } from "./lib/maintenance";
import { maintenanceHtml } from "./lib/maintenance-page";

const intlMiddleware = createMiddleware(routing);

/** A day is ample: the token is rotated on every session write regardless. */
const CSRF_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24;

/**
 * Paths a maintenance gate must never block, regardless of role — checked
 * against the pathname with any non-default locale prefix already stripped.
 *
 * `/sign-in`: without this exemption maintenance mode is UNRECOVERABLE.
 * STAFF/ADMIN bypass the gate by carrying a privileged session cookie, but a
 * staff member visiting fresh (a new device, a cleared cookie jar) has no
 * session YET — signing in is how one gets minted, and if `/sign-in` were
 * itself gated, nobody could ever complete that first sign-in while
 * maintenance is on. The route handlers that actually mint the cookie
 * (`/api/auth/login`, `/api/auth/otp/verify`) are already outside this
 * middleware's matcher entirely (see `config` below and
 * `middleware.test.ts`'s own regression test for it), so no separate
 * exemption is needed there.
 *
 * `/checkout/processing`: the one page a customer reaches ALREADY having
 * paid — Whop's hosted checkout returns the browser here, and the order is
 * confirmed by a webhook this page polls for. A maintenance page at that
 * exact moment reads as "did my payment fail?" to someone who has already
 * been charged. `/checkout` itself (the form, before any charge) is
 * deliberately NOT exempt — no money has moved yet, so blocking it is both
 * safe and consistent with "new browsing is closed."
 */
const MAINTENANCE_EXEMPT_PATHS: readonly string[] = ["/sign-in", "/checkout/processing"];

/**
 * Locale routing, the double-submit CSRF token, and the maintenance gate.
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
 *
 * MAINTENANCE MODE — §2 of
 * `docs/superpowers/specs/2026-09-15-storefront-admin-expansion.md`. The
 * check is deliberately CHEAP on the common (off) path: `isMaintenanceModeOn`
 * reads an in-memory cache (see `lib/maintenance.ts` for the TTL/fail-open
 * design), and the session is decoded ONLY when the flag is actually on — a
 * misconfigured `SESSION_SECRET` must not crash every ordinary page load,
 * only the one path that needs to prove a caller privileged. It is checked
 * BEFORE `intlMiddleware` runs at all: there is no reason to pay for locale
 * routing on a request this function is about to answer with a flat 503.
 */
export default async function middleware(request: NextRequest): Promise<NextResponse> {
  const pathname = stripLocalePrefix(request.nextUrl.pathname);

  if (
    !MAINTENANCE_EXEMPT_PATHS.includes(pathname) &&
    (await isMaintenanceModeOn()) &&
    !(await isRequestPrivileged(request))
  ) {
    return maintenanceResponse(localeOf(request));
  }

  const response = intlMiddleware(withoutBrowserLanguage(request));

  if (request.cookies.get(CSRF_COOKIE_NAME) === undefined) {
    response.cookies.set(
      CSRF_COOKIE_NAME,
      createCsrfToken(),
      csrfCookieAttributes(CSRF_COOKIE_MAX_AGE_SECONDS),
    );
  }

  return response;
}

/**
 * The request as next-intl should see it: WITHOUT `Accept-Language`.
 *
 * English is the front door (the client's decision, November 2026): a first
 * visit to `/` is served in English and the age gate asks which language to
 * continue in. Left alone, next-intl would read the browser's language first
 * and bounce a Spanish browser straight to `/es` — the visitor would never see
 * the English entrance the client asked for.
 *
 * The `NEXT_LOCALE` cookie is untouched, so an explicit choice still sticks:
 * once a visitor picks Español in the gate (or the header switcher), coming
 * back to `/` takes them to `/es`. That is the difference between ignoring the
 * browser's guess and ignoring the person.
 */
function withoutBrowserLanguage(request: NextRequest): NextRequest {
  if (!request.headers.has("accept-language")) return request;
  const headers = new Headers(request.headers);
  headers.delete("accept-language");
  return new NextRequest(request.url, { headers, method: request.method });
}

/**
 * True when the caller's OWN session cookie proves STAFF/ADMIN.
 *
 * Session decoding is `crypto.subtle`-only (Edge-safe — see
 * `lib/session/read.ts`'s own header comment) but is not free, which is
 * exactly why the caller only reaches this once maintenance mode is
 * confirmed on. ANY failure here — no cookie, a tampered or expired one, a
 * missing `SESSION_SECRET` — degrades to "not privileged," never to a thrown
 * error: this function deciding "let me through" is a security question, and
 * the safe default on doubt is the maintenance page, not a 500 that also
 * takes down every other visitor's request.
 */
async function isRequestPrivileged(request: NextRequest): Promise<boolean> {
  try {
    const session = await readSessionFrom(
      request.cookies,
      sessionSecret(),
      sessionCookieName(),
    );
    return session !== null && isPrivileged(session);
  } catch {
    return false;
  }
}

function maintenanceResponse(locale: Locale): NextResponse {
  return new NextResponse(maintenanceHtml(locale), {
    status: 503,
    headers: {
      "content-type": "text/html; charset=utf-8",
      // An hour: long enough that a crawler does not hammer the site while
      // it is down, short enough that "temporary" stays true if an admin
      // forgets to flip the flag back.
      "retry-after": "3600",
    },
  });
}

/** The request's locale, from the URL alone — no cookie, no Accept-Language. */
function localeOf(request: NextRequest): Locale {
  for (const locale of STOREFRONT_LOCALES) {
    if (locale === DEFAULT_STOREFRONT_LOCALE) continue;
    const prefix = `/${locale}`;
    if (request.nextUrl.pathname === prefix || request.nextUrl.pathname.startsWith(`${prefix}/`)) {
      return locale;
    }
  }
  return DEFAULT_STOREFRONT_LOCALE;
}

/**
 * `pathname` with any locale prefix removed, for exemption matching.
 *
 * The DEFAULT locale's prefix too: `/en/sign-in` is a real URL (next-intl
 * redirects it to `/sign-in`), and this check runs BEFORE that redirect, so a
 * maintenance gate that only knew the non-default prefixes would lock staff
 * out at exactly the path that exists to let them in.
 */
function stripLocalePrefix(pathname: string): string {
  for (const locale of STOREFRONT_LOCALES) {
    const prefix = `/${locale}`;
    if (pathname === prefix) return "/";
    if (pathname.startsWith(`${prefix}/`)) return pathname.slice(prefix.length);
  }
  return pathname;
}

export const config = { matcher: "/((?!api|_next|_vercel|.*\\..*).*)" };
