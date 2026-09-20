import { NextResponse, type NextRequest } from "next/server";
import { notFound } from "next/navigation";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { isApiError, visitPartnerLink } from "@/lib/api";
import { referralCookieAttributes, REFERRAL_DISCOUNT_COOKIE } from "@/lib/referral/referral-cookie";
import { absoluteUrl } from "@/lib/site";

/**
 * A partner's vanity link: `nexumlabs.eu/<slug>` (or `/en/<slug>`).
 *
 * A ROUTE HANDLER, NOT A PAGE — this codebase's own documented Next 15
 * constraint: "a server COMPONENT cannot set a cookie... only a route
 * handler, a server action or middleware can" (see `middleware.ts`'s own
 * comment). Setting the referral cookie is the entire reason this exists as
 * `route.ts` rather than `page.tsx`.
 *
 * NEVER SHADOWS A REAL ROUTE. Next resolves STATIC segments
 * (`/products`, `/cart`, `/checkout`, …) before a DYNAMIC catch-all like this
 * one, so this file is only ever reached for a segment that matches no other
 * top-level route — and `RESERVED_PARTNER_SLUGS` on the API refuses to let an
 * admin create a link that collides with one of those segments in the first
 * place, so the two defences agree rather than one merely hoping the other
 * holds.
 *
 * PROXIED TO THE API SERVER-SIDE, deliberately — see `visitPartnerLink`'s own
 * doc comment for why this particular proxy is fine despite this codebase's
 * general "the browser talks to the API directly" rule, and
 * `THROTTLE_RULES.partnerLinkVisit` on the API side for the rate-limit
 * consequence of that choice.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ locale: string; partnerSlug: string }> },
): Promise<NextResponse> {
  const { locale: rawLocale, partnerSlug } = await params;
  const locale = isStorefrontLocale(rawLocale) ? rawLocale : DEFAULT_STOREFRONT_LOCALE;
  // `absoluteUrl` (NEXT_PUBLIC_SITE_URL), NEVER `new URL(path, request.url)`.
  // In THIS hosting setup `request.url` reflects the container's own bind
  // address (confirmed live: it produced `https://0.0.0.0:3000/`, which no
  // browser can navigate to) rather than the public-facing domain — the same
  // reason `sitemap.ts` and the JSON-LD block already resolve every absolute
  // URL through this helper instead of trusting the request.
  const home = new URL(absoluteUrl(locale, "/"));

  let result: Awaited<ReturnType<typeof visitPartnerLink>>;
  try {
    result = await visitPartnerLink(partnerSlug);
  } catch (cause) {
    if (isApiError(cause) && cause.isNotFound) {
      notFound();
    }
    // Any OTHER failure (the API unreachable, a 500, a rate limit) degrades to
    // a plain redirect home rather than a broken-looking page for what is, to
    // the visitor, a marketing link — but it is NOT treated as a 404: this
    // slug may be perfectly real, so no cookie is set and nothing is claimed
    // either way.
    return NextResponse.redirect(home, 307);
  }

  const response = NextResponse.redirect(home, 307);

  // Nothing to auto-apply — see `visitPartnerLink`'s own doc comment for why
  // this is still a legitimate, fully-counted outcome rather than a failure.
  if (result.discountCode !== null) {
    response.cookies.set(REFERRAL_DISCOUNT_COOKIE, result.discountCode, referralCookieAttributes());
  }

  return response;
}
