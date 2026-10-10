import type { Locale } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, localePathname } from "@nexum/i18n";

/**
 * Links out of the storefront and into the customer's own account.
 *
 * The customer's account area is `apps/dashboard`, a separate Next application
 * on its own origin. The link is therefore ABSOLUTE and configured, not a route:
 * the storefront cannot resolve it through the router because it is not part of
 * this app's routing tree.
 *
 * WHY AN ABSENT VARIABLE HIDES THE LINK INSTEAD OF FALLING BACK. The old code
 * defaulted to a hardcoded production hostname, which meant a misconfigured
 * environment silently sent customers to a different deployment's account page —
 * a failure that looks exactly like a working link. `null` means "do not render
 * the control", and every caller has to handle that.
 *
 * THE PATHS MIRROR `apps/dashboard/src/app/[locale]/(customer)/`. A route GROUP
 * contributes no URL segment, so the customer overview is the origin root and
 * the order history is `/orders`. An anonymous visitor is redirected to
 * `/sign-in` by that layout, which is why the header links to the root rather
 * than to the sign-in page directly — a signed-in customer should not be sent
 * through a login screen they do not need.
 *
 * THE LINK CARRIES THE ACTIVE LOCALE. The dashboard routes `as-needed` exactly
 * like this app, so its root is Spanish; a bare origin link dropped every
 * English or French visitor into a Spanish account area.
 */

/** The dashboard origin, or null when this deployment has none configured. */
export function accountOrigin(): string | null {
  const url = process.env.NEXT_PUBLIC_ACCOUNT_URL;
  if (url === undefined || url.trim() === "") return null;
  return url.replace(/\/+$/, "");
}

/** Account home in `locale`, or null when there is no dashboard to link to. */
export function accountUrl(locale: Locale = DEFAULT_STOREFRONT_LOCALE): string | null {
  const origin = accountOrigin();
  return origin === null ? null : `${origin}${localePathname(locale, "/")}`;
}

/** The customer's order history, or null. */
export function ordersUrl(locale: Locale = DEFAULT_STOREFRONT_LOCALE): string | null {
  const origin = accountOrigin();
  return origin === null ? null : `${origin}${localePathname(locale, "/orders")}`;
}
