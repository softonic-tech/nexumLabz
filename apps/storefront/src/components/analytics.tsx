"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { useTranslations } from "next-intl";

import { Link, usePathname } from "@/i18n/navigation";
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
  metaPixelId,
  tiktokPixelId,
  trackPageView,
  umamiScriptUrl,
  umamiWebsiteId,
} from "@/lib/analytics/trackers";

/**
 * The storefront's measurement: Google Analytics 4, the Meta pixel and the
 * TikTok pixel behind one cookie banner, plus cookieless Umami for everyone.
 *
 * Nothing that sets a cookie loads until the visitor presses "accept" (basic
 * consent, see `lib/analytics/consent.ts`). Once granted, each configured tag
 * loads and records the landing page; later client-side route changes are
 * recorded by GA4's enhanced measurement itself and by `trackPageView` for the
 * pixels. Shop events go through `trackEvent` in `lib/analytics/trackers.ts`.
 * Choosing "reject" after an earlier "accept" reloads the page, the only way
 * to unload tags that are already running.
 *
 * The banner renders only when a cookie-setting tracker is configured: asking
 * about cookies the site does not set would be noise. Umami needs no consent.
 */
export function Analytics() {
  const gaId = measurementId();
  const metaId = metaPixelId();
  const tiktokId = tiktokPixelId();
  const umamiId = umamiWebsiteId();
  const t = useTranslations("cookies");
  const pathname = usePathname();
  // undefined until mounted: storage is browser-only, and rendering the banner
  // on the server would flash it at visitors who already chose.
  const [consent, setConsent] = useState<AnalyticsConsent | null | undefined>(undefined);
  // The banner waits for the age gate: while the gate is open the page is
  // inert, so a banner over it covers the gate's button and cannot be clicked.
  const [ageAccepted, setAgeAccepted] = useState(false);
  const firstPath = useRef<string | null>(null);

  useEffect(() => {
    captureClickIds();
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

  // The landing page is recorded by each pixel's own init; every later route
  // change is a page view the pixels would otherwise never see.
  useEffect(() => {
    if (firstPath.current === null) {
      firstPath.current = pathname;
      return;
    }
    trackPageView();
  }, [pathname]);

  function choose(next: AnalyticsConsent): void {
    const wasGranted = readConsent() === "granted" || consent === "granted";
    writeConsent(next);
    setConsent(next);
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

      {consent === "granted" && metaId !== null && (
        <Script
          id="meta-pixel"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${metaId}');fbq('track','PageView');`,
          }}
        />
      )}

      {consent === "granted" && tiktokId !== null && (
        <Script
          id="tiktok-pixel"
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js",o=n&&n.partner;ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=r,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};n=d.createElement("script");n.type="text/javascript",n.async=!0,n.src=r+"?sdkid="+e+"&lib="+t;e=d.getElementsByTagName("script")[0];e.parentNode.insertBefore(n,e)};ttq.load('${tiktokId}');ttq.page();}(window,document,'ttq');`,
          }}
        />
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
