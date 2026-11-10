"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { useTranslations } from "next-intl";

import { Link, usePathname } from "@/i18n/navigation";
import { AGE_ACCEPTED_EVENT, hasAcceptedAgeGate } from "@/lib/age-gate";
import {
  CONSENT_DECIDED_EVENT,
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
  tiktokPixelId,
  trackPageView,
  umamiScriptUrl,
  umamiWebsiteId,
} from "@/lib/analytics/trackers";
import { loadTikTokPixel } from "@/lib/analytics/tiktok-pixel";
import { updateGoogleConsent } from "@/lib/analytics/google-consent";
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
 * The storefront's measurement: Google Analytics 4 behind one cookie banner,
 * plus cookieless Umami for everyone.
 *
 * Nothing that sets a cookie loads until the visitor presses "accept" (basic
 * consent, see `lib/analytics/consent.ts`). Once granted, GA4 loads and records
 * the landing page; later client-side route changes are recorded by GA4's
 * enhanced measurement itself. Shop events go through `trackEvent` in
 * `lib/analytics/trackers.ts`.
 *
 * GOOGLE TAG MANAGER (`NEXT_PUBLIC_GTM_ID`, the client's container) is NOT
 * loaded here. It runs Google Consent Mode v2 advanced: the root layout puts it
 * in `<head>` on every page with consent DENIED by default
 * (`lib/analytics/google-consent.ts`), and this banner only updates that state.
 * If both GTM and the direct GA4 id are set, GA4 must NOT also be configured
 * inside the container, or every page view is counted twice.
 *
 * THE TIKTOK PIXEL (`NEXT_PUBLIC_TIKTOK_PIXEL_ID`) is split the same way: the
 * root layout puts TikTok's stub in `<head>` and loads the pixel there for a
 * returning visitor who accepted (`lib/analytics/tiktok-pixel.ts`); this
 * banner loads it when a new visitor accepts, and tells it about client-side
 * route changes, which it does not see by itself.
 *
 * NO META PIXEL. It was removed at the client's request (November 2026).
 *
 * Choosing "reject" after an "accept" that took effect on this page reloads
 * it, the only way to unload tags that are already running.
 *
 * Rejecting under Consent Mode needs no reload for Google's tags, which
 * stop using cookies on the update; the reload stays for anything else the
 * container may have started.
 *
 * The banner renders only when a cookie-setting tracker is configured: asking
 * about cookies the site does not set would be noise. Umami needs no consent.
 */
export function Analytics() {
  const gaId = measurementId();
  const gtmId = gtmContainerId();
  const umamiId = umamiWebsiteId();
  const tiktokId = tiktokPixelId();
  const t = useTranslations("cookies");
  // undefined until mounted: storage is browser-only, and rendering the banner
  // on the server would flash it at visitors who already chose.
  const [consent, setConsent] = useState<AnalyticsConsent | null | undefined>(undefined);
  // The banner waits for the age gate: while the gate is open the page is
  // inert, so a banner over it covers the gate's button and cannot be clicked.
  const [ageAccepted, setAgeAccepted] = useState(false);
  // Did cookie-setting tags start on this page? Then a later "reject" must
  // reload to unload them — including after the footer cleared the stored
  // answer to reopen the banner, which a storage read alone cannot see.
  const tagsRan = useRef(false);
  const pathname = usePathname();
  const firstPath = useRef<string | null>(null);

  useEffect(() => {
    captureClickIds();
    handleLanding();
    const stored = readConsent();
    if (stored === "granted") tagsRan.current = true;
    setConsent(stored);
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

  // The landing page is recorded when the pixel loads; every later route
  // change is a page view it would otherwise never see.
  useEffect(() => {
    if (firstPath.current === null) {
      firstPath.current = pathname;
      return;
    }
    trackPageView();
  }, [pathname]);

  function choose(next: AnalyticsConsent): void {
    writeConsent(next);
    setConsent(next);
    // Accepting keeps this visit's source for 30 days; rejecting deletes it.
    applyTrafficConsent(next === "granted");
    if (gtmId !== null) updateGoogleConsent(next === "granted");
    if (next === "granted") {
      tagsRan.current = true;
      if (tiktokId !== null) loadTikTokPixel(tiktokId);
    }
    window.dispatchEvent(new Event(CONSENT_DECIDED_EVENT));
    if (next === "denied" && tagsRan.current) window.location.reload();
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
