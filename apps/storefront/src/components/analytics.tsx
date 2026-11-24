"use client";

import { useEffect, useState } from "react";
import Script from "next/script";

import { measurementId, readConsent } from "@/lib/analytics/consent";
import { captureClickIds, umamiScriptUrl, umamiWebsiteId } from "@/lib/analytics/trackers";
import { captureTraffic } from "@/lib/analytics/traffic";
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
 * The storefront's measurement: Google Tag Manager under Consent Mode, an
 * optional direct GA4 tag, and cookieless Umami for everyone.
 *
 * THERE IS NO COOKIE BANNER (client request, November 2026). Consent is
 * granted by default (`lib/analytics/consent.ts`); an answer a visitor stored
 * before the banner was removed — a "reject" included — is still honoured.
 *
 * GOOGLE TAG MANAGER (`NEXT_PUBLIC_GTM_ID`, the client's container) is NOT
 * loaded here: the root layout puts it in `<head>` on every page with its
 * consent default (`lib/analytics/google-consent.ts`). If both GTM and the
 * direct GA4 id are set, GA4 must NOT also be configured inside the
 * container, or every page view is counted twice.
 *
 * NO AD PIXEL IN THE SITE'S CODE. The TikTok pixel lives in the client's Tag
 * Manager container, which they manage (November 2026).
 */
export function Analytics() {
  const gaId = measurementId();
  const umamiId = umamiWebsiteId();
  // false until mounted: storage is browser-only.
  const [analyticsGranted, setAnalyticsGranted] = useState(false);

  useEffect(() => {
    captureClickIds();
    handleLanding();
    setAnalyticsGranted(readConsent().analytics);
  }, []);

  // Every id below passed its documented-shape check, so it is safe to inline.
  return (
    <>
      {umamiId !== null && (
        <Script src={umamiScriptUrl()} data-website-id={umamiId} strategy="afterInteractive" />
      )}

      {analyticsGranted && gaId !== null && (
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
    </>
  );
}
