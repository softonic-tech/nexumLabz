import { z } from "zod";
import {
  customerSchema,
  emailSchema,
  registerRequestSchema,
  requestLoginCodeSchema,
  verifyEmailSchema,
  verifyLoginCodeSchema,
  type Customer,
  type Locale,
} from "@nexum/contracts";
import { acknowledgementSchema, loginResultSchema, type Acknowledgement, type LoginResult } from "@nexum/session";
import { apiRequest } from "./http";

/**
 * Mirrors `resendVerificationSchema` in `apps/api/src/modules/auth/dto/auth.dto.ts`.
 *
 * Restated rather than imported because that file lives on the SERVER side of the
 * Nx boundary (`scope:server`) and a `scope:web` app may not depend on it — the
 * same boundary that keeps Prisma out of this bundle. It is the only auth request
 * shape @nexum/contracts does not carry; `registerRequestSchema` and
 * `verifyEmailSchema` both do and are imported above rather than copied.
 */
const resendVerificationRequestSchema = z
  .object({ email: emailSchema, turnstileToken: z.string().min(1) })
  .strict();

/**
 * The API's auth endpoints.
 *
 * THIS FILE HAS TWO HALVES AND THE LINE BETWEEN THEM IS A SECURITY BOUNDARY.
 *
 * 1. SERVER-ONLY (`login`, `logout`, `fetchCurrentCustomer`). Each one either
 *    receives or returns TOKEN MATERIAL, which is exactly what must not reach a
 *    browser. They are called from `src/app/api/auth/**` — the BFF route
 *    handlers that hold the token pair in a sealed httpOnly cookie — and never
 *    from a component.
 *
 * 2. PUBLIC (`registerCustomer`, `verifyEmailToken`, `resendVerificationEmail`).
 *    None of these can return a token: all three answer with the same neutral
 *    `{ status: "accepted" }` acknowledgement. They are therefore called
 *    DIRECTLY FROM THE BROWSER, like the cart and the contact form, and the
 *    absence of a route handler in front of them is a deliberate decision — see
 *    the note on the public section below.
 *
 * The shapes come from `@nexum/session` rather than being redeclared, because
 * the dashboard's BFF parses the same responses and two copies of a token schema
 * is two things to keep in step.
 */

// ---------------------------------------------------------------------------
// 1. Server-only — these carry tokens.
// ---------------------------------------------------------------------------

export interface LoginCredentials {
  readonly email: string;
  readonly password: string;
  readonly totpCode?: string | undefined;
  readonly recoveryCode?: string | undefined;
}

/**
 * Authenticate. Throws `ApiError` on failure so the caller can forward the
 * envelope verbatim — including the API's identical message for "no such
 * account" and "wrong password".
 */
export async function login(credentials: LoginCredentials): Promise<LoginResult> {
  const response = await apiRequest({
    method: "POST",
    path: "/auth/login",
    schema: loginResultSchema,
    body: credentials,
  });
  return response.data;
}

/**
 * What a caller supplies to redeem a mailed sign-in code.
 *
 * THE FIELD IS `loginCode`, NEVER `code`. `totpCode` is a SECOND six-digit field
 * in the same body and the two are not interchangeable: one is a mailed bearer
 * credential, the other proves possession of a device. Two identically-shaped
 * fields called `code` and `totpCode` is the confusion this naming prevents.
 */
export interface LoginCodeCredentials {
  readonly email: string;
  readonly loginCode: string;
  readonly totpCode?: string | undefined;
}

/**
 * Redeem a mailed sign-in code.
 *
 * SERVER-ONLY, and that is not a style choice: this returns the SAME
 * discriminated union as `login` — either `requiresTwoFactor: true` or a
 * customer WITH a token pair — and that pair's contract says it must never be
 * forwarded to a browser. It is called from `app/api/auth/otp/verify/route.ts`
 * and from nowhere else. Its sibling `requestLoginCode` carries no token
 * material and therefore goes direct from the browser; see the public section.
 *
 * THE API IS STATELESS BETWEEN THE TWO 2FA LEGS. It deliberately does not
 * consume the code when it answers `requiresTwoFactor: true`, so the client
 * re-posts the same `loginCode` alongside the `totpCode`. Nothing is remembered
 * server-side between them.
 *
 * Throws `ApiError` on failure. Every rejection the API can produce here — a
 * bad code, an expired one, an exhausted one, an unknown account — is the
 * IDENTICAL 401, and no caller may reintroduce a distinction between them.
 */
export async function verifyLoginCode(input: LoginCodeCredentials): Promise<LoginResult> {
  const response = await apiRequest({
    method: "POST",
    path: "/auth/login-code/verify",
    schema: loginResultSchema,
    body: verifyLoginCodeSchema.parse(input),
    cache: "no-store",
  });
  return response.data;
}

/**
 * Revoke server-side. Best-effort by contract: the caller clears the local
 * cookie regardless, because a user who clicked "sign out", saw an error and
 * walked away from a shared machine must not still be signed in.
 */
export async function logout(
  accessToken: string,
  body: { readonly refreshToken: string; readonly allDevices: boolean },
): Promise<void> {
  await apiRequest({
    method: "POST",
    path: "/auth/logout",
    // The body is discarded; only the status matters. `z.unknown()` keeps the
    // transport's "every response is parsed" invariant without asserting a shape
    // this caller does not read.
    schema: z.unknown(),
    body,
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

/**
 * The signed-in customer, read fresh from the API.
 *
 * The sealed session caches an email for cheap rendering, but the NAME is read
 * from here so a customer who edits their profile in the dashboard sees the
 * change in the store without having to sign out and back in.
 */
export async function fetchCurrentCustomer(accessToken: string): Promise<Customer> {
  const response = await apiRequest({
    method: "GET",
    path: "/auth/me",
    schema: customerSchema,
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  return response.data;
}

// ---------------------------------------------------------------------------
// 2. Public — browser-callable. No tokens cross any of these.
// ---------------------------------------------------------------------------

/**
 * WHY THESE THREE POST STRAIGHT TO THE API AND NOT THROUGH A ROUTE HANDLER.
 *
 * The dashboard proxies its equivalents (`/api/auth/register` and friends)
 * because everything it does is server-side anyway. Copying that here would
 * break rate limiting in a way that is invisible until it bites: the API's
 * throttle guard derives the client IP from `req.ip` / `socket.remoteAddress`
 * and DELIBERATELY does not trust `X-Forwarded-For` (a header any client can
 * forge, which would make the limiter bypassable). Behind a Next proxy every
 * registration in the world would arrive from ONE address — the storefront
 * container's — and `AUTH_RATE_LIMITS.register` would become a SITE-WIDE budget
 * that a single bot could exhaust for every real customer. `lib/api/contact.ts`
 * records the same reasoning for the same reason.
 *
 * The rule the storefront follows is therefore narrow: a route handler exists
 * ONLY for an endpoint that returns token material. `POST /v1/auth/login` does;
 * these do not.
 *
 * ALL THREE RETURN THE SAME NEUTRAL ACKNOWLEDGEMENT whether or not the address
 * exists. That uniformity IS the anti-enumeration control, and it is why nothing
 * downstream may branch on "already registered" — there is no such answer to
 * branch on, and inventing one in the UI would rebuild the oracle the API was
 * designed to remove.
 */

/**
 * What a caller supplies to register.
 *
 * Deliberately NOT `z.input<typeof registerRequestSchema>`: `preferredLocale`
 * and `marketingConsent` carry contract defaults and would become optional,
 * which is the wrong shape for a form that always knows both. `turnstileToken`
 * is required and must be NON-EMPTY — see `readTurnstileToken`.
 */
export interface RegistrationInput {
  readonly email: string;
  readonly password: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly preferredLocale: Locale;
  readonly turnstileToken: string;
  readonly marketingConsent: boolean;
}

/**
 * Create an account.
 *
 * The body is validated by `registerRequestSchema` BEFORE the request leaves, so
 * a too-short password fails locally instead of spending one of the caller's
 * rate-limited attempts to be told the same thing. Throws `ApiError` on failure;
 * callers branch on `code`, never on the message.
 */
export async function registerCustomer(
  input: RegistrationInput,
): Promise<Acknowledgement> {
  const { data } = await apiRequest({
    method: "POST",
    path: "/auth/register",
    schema: acknowledgementSchema,
    body: registerRequestSchema.parse(input),
    // Never cached, and not merely because it is a POST: this request carries a
    // password.
    cache: "no-store",
  });
  return data;
}

/**
 * Redeem an email-verification token.
 *
 * POST, never a GET landing page that redeems on load. Mail clients and
 * corporate link scanners PREFETCH links, and a GET that consumed the single-use
 * token would be spent by the scanner before the recipient ever clicked — they
 * would be shown "this link has expired" on a link they never opened.
 */
export async function verifyEmailToken(token: string): Promise<Acknowledgement> {
  const { data } = await apiRequest({
    method: "POST",
    path: "/auth/verify-email",
    schema: acknowledgementSchema,
    body: verifyEmailSchema.parse({ token }),
    cache: "no-store",
  });
  return data;
}

/**
 * Ask for a one-time sign-in code by email.
 *
 * DIRECT TO THE API, because nothing here can return a token and the narrow
 * rule that earns a route handler — "it handles token material" — therefore
 * does not apply.
 *
 * DO NOT REPEAT THE CONTACT-FORM ARGUMENT HERE; IT IS FALSE FOR THIS ROUTE.
 * `lib/api/contact.ts` avoids a proxy because `/v1/contact` is guarded by
 * `ThrottleGuard`, which keys on the socket address with `trust proxy` unset —
 * so proxying really would collapse every caller into one bucket. The auth
 * routes have no such guard: `AuthRateLimitGuard` is provided but installed
 * NOWHERE (`auth.policy.ts` says so outright), and this endpoint's only budget,
 * `loginCodeRequest`, is keyed on the EMAIL IN THE BODY at the service layer —
 * which is unaffected by who makes the call. Keeping it direct is still right;
 * the reason is the token rule, not a throttle that does not exist.
 *
 * CAPTCHA-GATED, because it sends mail to an address the CALLER names: without
 * it, this endpoint is a free mail cannon pointed at anyone. `turnstileToken`
 * must be non-empty; see `readTurnstileToken`.
 *
 * THE ANSWER IS THE SAME 202 WHETHER OR NOT THE ADDRESS HAS AN ACCOUNT, and the
 * server burns comparable work either way. That uniformity IS the
 * anti-enumeration control: there is nothing here to branch on, and inventing a
 * branch in the UI would rebuild the oracle the API was built not to be.
 */
export async function requestLoginCode(input: {
  readonly email: string;
  readonly turnstileToken: string;
}): Promise<Acknowledgement> {
  const { data } = await apiRequest({
    method: "POST",
    path: "/auth/login-code/request",
    schema: acknowledgementSchema,
    body: requestLoginCodeSchema.parse(input),
    cache: "no-store",
  });
  return data;
}

/** Re-send the verification link. Neutral acknowledgement, same as register. */
export async function resendVerificationEmail(input: {
  readonly email: string;
  readonly turnstileToken: string;
}): Promise<Acknowledgement> {
  const { data } = await apiRequest({
    method: "POST",
    path: "/auth/resend-verification",
    schema: acknowledgementSchema,
    body: resendVerificationRequestSchema.parse(input),
    cache: "no-store",
  });
  return data;
}
