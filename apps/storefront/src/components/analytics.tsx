"use client";

import { useEffect, useState } from "react";
import Script from "next/script";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { AGE_ACCEPTED_EVENT, hasAcceptedAgeGate } from "@/lib/age-gate";
import {
  CONSENT_RESET_EVENT,
  clearConsent,
  measurementId,
  readConsent,
  writeConsent,
  type AnalyticsConsent,
} from "@/lib/analytics/consent";
import {
  captureClickIds,
  consentTrackersConfigured,
  gtmContainerId,
  umamiScriptUrl,
  umamiWebsiteId,
} from "@/lib/analytics/trackers";
import { applyTrafficConsent, captureTraffic } from "@/lib/analytics/traffic";
import { recordVisit } from "@/lib/api";

/**
 * One landing per page load, even under React's development double-invoke of
 * effects — a module flag, because the second run is a fresh effect closure.
 */
let landingHandled = false;

function handleLanding(): void {
  if (landingHandled) return;
  landingHandled = true;
  const signals = captureTraffic();
  // Fire-and-forget: a lost visit is a counter one short, never a shopper's problem.
  if (signals !== null) void recordVisit(signals).catch(() => undefined);
}

/**
 * Google Consent Mode v2 + the standard GTM loader, as ONE inline script so the
 * consent state is guaranteed to be on the dataLayer before `gtm.js` reads it.
 *
 * The consent helper is a LOCAL function on purpose: defining a global `gtag`
 * here would make `trackEvent` push gtag-style arguments for a GA4 tag that may
 * not exist. This script only ever runs after "accept" (basic consent — see
 * the component note), so the state it declares is "granted".
 */
function gtmBootstrap(containerId: string): string {
  return (
    "(function(w,d,s,l,i){w[l]=w[l]||[];function c(){w[l].push(arguments);}" +
    "c('consent','default',{ad_storage:'granted',analytics_storage:'granted',ad_user_data:'granted',ad_personalization:'granted'});" +
    "w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});" +
    "var f=d.getElementsByTagName(s)[0],j=d.createElement(s);j.async=true;" +
    "j.src='https://www.googletagmanager.com/gtm.js?id='+i;f.parentNode.insertBefore(j,f);" +
    `})(window,document,'script','dataLayer','${containerId}');`
  );
}

/**
 * The storefront's measurement: Google Analytics 4 behind one cookie banner,
 * plus cookieless Umami for everyone.
 *
 * Nothing that sets a cookie loads until the visitor presses "accept" (basic
 * consent, see `lib/analytics/consent.ts`). Once granted, GA4 loads and records
 * the landing page; later client-side route changes are recorded by GA4's
 * enhanced measurement itself. Shop events go through `trackEvent` in
 * `lib/analytics/trackers.ts`.
 *
 * GOOGLE TAG MANAGER (`NEXT_PUBLIC_GTM_ID`, the client's container) follows the
 * same basic-consent rule as GA4: the container is not on the page at all until
 * "accept". Google's install note says "immediately after <head>", but a
 * container in <head> runs before anyone has answered the banner, and whatever
 * the client adds to it later would set cookies without consent. For the same
 * reason there is no `<noscript>` iframe: a visitor without JavaScript can never
 * see the banner, so they never consent. If both GTM and the direct GA4 id are
 * set, GA4 must NOT also be configured inside the container, or every page view
 * is counted twice.
 *
 * NO META OR TIKTOK PIXEL. Both were removed at the client's request
 * (November 2026). If those platforms are wanted again, they belong inside the
 * Tag Manager container behind its consent checks, not back in this file.
 * Choosing "reject" after an earlier "accept" reloads the page, the only way
 * to unload tags that are already running.
 *
 * The banner renders only when a cookie-setting tracker is configured: asking
 * about cookies the site does not set would be noise. Umami needs no consent.
 */
export function Analytics() {
  const gaId = measurementId();
  const gtmId = gtmContainerId();
  const umamiId = umamiWebsiteId();
  const t = useTranslations("cookies");
  // undefined until mounted: storage is browser-only, and rendering the banner
  // on the server would flash it at visitors who already chose.
  const [consent, setConsent] = useState<AnalyticsConsent | null | undefined>(undefined);
  // The banner waits for the age gate: while the gate is open the page is
  // inert, so a banner over it covers the gate's button and cannot be clicked.
  const [ageAccepted, setAgeAccepted] = useState(false);

  useEffect(() => {
    captureClickIds();
    handleLanding();
    setConsent(readConsent());
    setAgeAccepted(hasAcceptedAgeGate());
    function ageGateAccepted(): void {
      setAgeAccepted(true);
    }
    window.addEventListener(AGE_ACCEPTED_EVENT, ageGateAccepted);
    function reopen(): void {
      clearConsent();
      setConsent(null);
    }
    window.addEventListener(CONSENT_RESET_EVENT, reopen);
    return () => {
      window.removeEventListener(CONSENT_RESET_EVENT, reopen);
      window.removeEventListener(AGE_ACCEPTED_EVENT, ageGateAccepted);
    };
  }, []);

  function choose(next: AnalyticsConsent): void {
    const wasGranted = readConsent() === "granted" || consent === "granted";
    writeConsent(next);
    setConsent(next);
    // Accepting keeps this visit's source for 30 days; rejecting deletes it.
    applyTrafficConsent(next === "granted");
    if (next === "denied" && wasGranted) window.location.reload();
  }

  // Every id below passed its documented-shape check, so it is safe to inline.
  return (
    <>
      {umamiId !== null && (
        <Script src={umamiScriptUrl()} data-website-id={umamiId} strategy="afterInteractive" />
      )}

      {consent === "granted" && gaId !== null && (
        <>
          <Script
            id="ga-init"
            strategy="afterInteractive"
            dangerouslySetInnerHTML={{
              __html: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${gaId}');`,
            }}
          />
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${gaId}`} strategy="afterInteractive" />
        </>
      )}

      {consent === "granted" && gtmId !== null && (
        <Script id="gtm" strategy="afterInteractive" dangerouslySetInnerHTML={{ __html: gtmBootstrap(gtmId) }} />
      )}

      {consent === null && ageAccepted && consentTrackersConfigured() && (
        <div className="cookie-banner" role="region" aria-label={t("title")}>
          <p className="cookie-banner__text">
            {t("message")}{" "}
            <Link href="/privacy" className="cookie-banner__link">
              {t("privacyLink")}
            </Link>
          </p>
          {/* Equal weight on purpose: refusing must be as easy as accepting. */}
          <div className="cookie-banner__actions">
            <button type="button" className="btn btn--primary btn--sm" onClick={() => choose("denied")}>
              {t("reject")}
            </button>
            <button type="button" className="btn btn--primary btn--sm" onClick={() => choose("granted")}>
              {t("accept")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/** The footer's "cookie preferences" control: reopens the banner. The footer renders it only when analytics is configured. */
export function CookiePreferencesButton({ className }: { readonly className?: string }) {
  const t = useTranslations("cookies");
  return (
    <button
      type="button"
      className={className}
      onClick={() => window.dispatchEvent(new Event(CONSENT_RESET_EVENT))}
    >
      {t("preferences")}
    </button>
  );
}
