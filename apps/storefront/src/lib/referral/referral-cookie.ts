import type { CookieAttributes } from "@nexum/session";

/**
 * The vanity-link referral cookie — set by `[partnerSlug]/route.ts`, read by
 * `cart-provider.tsx` to auto-apply the referring partner's discount code.
 *
 * NOT the session cookie, and deliberately NOT scoped like it
 * (`@/lib/session/cookies.ts`'s `cookieScope()` spans BOTH the storefront and
 * the dashboard for single sign-on — this cookie has nothing to do with
 * identity and no reason to leave the storefront's own host). Host-only in
 * every environment.
 *
 * NOT HttpOnly, by necessity: `cart-provider.tsx` is a CLIENT component and
 * has to read this cookie itself to decide whether to auto-apply. It holds a
 * discount CODE, never token material, so the same exposure trade-off the
 * cart-token cookie already accepts applies here too — see
 * `lib/api/cart-token.ts`'s own doc comment.
 */
export const REFERRAL_DISCOUNT_COOKIE = "nexum_ref_discount";

/** The "Cookie de 30 días" the affiliate sign-up page already promises. */
export const REFERRAL_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/** Attributes for `NextResponse.cookies.set` in the route handler. */
export function referralCookieAttributes(): CookieAttributes {
  return {
    httpOnly: false,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: REFERRAL_COOKIE_MAX_AGE_SECONDS,
  };
}

/**
 * Reads the stored referral code. Null in a server context, when nothing is
 * stored, or when what IS stored does not look like a code we would have
 * written ourselves — same defensive shape as `readStoredCartToken`.
 */
export function readReferralDiscountCode(): string | null {
  if (typeof document === "undefined") return null;

  let cookieString: string;
  try {
    // See `readStoredCartToken`'s own comment: a restricted in-app-browser
    // WebView can throw on `document.cookie` access.
    cookieString = document.cookie;
  } catch {
    return null;
  }

  const match = new RegExp(`(?:^|;\\s*)${REFERRAL_DISCOUNT_COOKIE}=([^;]*)`).exec(cookieString);
  const raw = match?.[1];
  if (raw === undefined || raw === "") return null;

  try {
    const decoded = decodeURIComponent(raw);
    return decoded.trim() === "" ? null : decoded;
  } catch {
    return null;
  }
}

/**
 * Clears the referral cookie after ONE auto-apply attempt, success or
 * failure.
 *
 * WHY THIS RUNS EVEN ON FAILURE: a code that failed to apply once (expired,
 * since deleted) will fail identically on every future cart read, so leaving
 * the cookie in place would only mean retrying a request that can never
 * succeed.
 *
 * WHY THIS RUNS EVEN ON SUCCESS, rather than leaving the cookie for future
 * reads to no-op against: `cart-provider.tsx`'s guard is "the cart has no
 * code yet", and a customer who explicitly REMOVES the auto-applied code
 * afterwards would otherwise see it silently reappear on their next page
 * load — overriding a choice they just made, which is exactly what this
 * feature promises never to do to a code THEY entered. Clearing the cookie
 * the moment its one job is done closes that gap.
 */
export function clearReferralDiscountCookie(): void {
  if (typeof document === "undefined") return;
  try {
    document.cookie = `${REFERRAL_DISCOUNT_COOKIE}=; path=/; max-age=0; samesite=lax`;
  } catch {
    // Fail silently — see `readReferralDiscountCode`.
  }
}
