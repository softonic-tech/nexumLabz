/**
 * The two origins this suite talks to.
 *
 * They live in one module because the CORS preflight in `global-setup.ts` has to
 * ask about EXACTLY the origin Playwright will browse from. Re-deriving either
 * default in a second file is how a guard ends up cheerfully verifying an origin
 * nobody uses.
 */

/**
 * Where the storefront under test is served.
 *
 * 3002 — not the 3100 of `pnpm dev` — because the suite starts its own dev server
 * (see `webServer` in `playwright.config.ts`) rather than fighting a developer's
 * for a port. That port is therefore a THIRD origin the API must allow, which is
 * precisely why the preflight check below exists.
 */
export const STOREFRONT_BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3002";

/**
 * Where the BROWSER reaches the platform API.
 *
 * The cart, the contact form and the post-checkout poll are client-side calls
 * straight to the API — that is the whole reason `NEXT_PUBLIC_API_URL` is public
 * — so this is a cross-origin request subject to CORS, not a same-origin fetch
 * through the Next server.
 *
 * `E2E_API_URL` overrides for a deployed target whose API is not the one this
 * machine's `.env` names.
 */
export const API_BASE_URL =
  process.env.E2E_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3333";
