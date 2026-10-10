"use client";

import { useEffect, useState } from "react";
import Script from "next/script";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import {
  CONSENT_RESET_EVENT,
  clearConsent,
  measurementId,
  readConsent,
  writeConsent,
  type AnalyticsConsent,
} from "@/lib/analytics/consent";

/**
 * Google Analytics 4 behind a cookie banner.
 *
 * Nothing from Google loads until the visitor presses "accept" (see
 * `lib/analytics/consent.ts` for why basic consent). Once granted, gtag.js is
 * loaded and configured; GA4's enhanced measurement records the client-side
 * route changes of this app as page views by itself, so no router hook is
 * needed. Choosing "reject" after an earlier "accept" reloads the page, which
 * is the only way to unload a tag that is already running.
 *
 * Renders NOTHING — no banner either — when no measurement id is configured:
 * a banner asking about cookies the site does not set would be noise.
 */
export function Analytics() {
  const id = measurementId();
  const t = useTranslations("cookies");
  // undefined until mounted: storage is browser-only, and rendering the banner
  // on the server would flash it at visitors who already chose.
  const [consent, setConsent] = useState<AnalyticsConsent | null | undefined>(undefined);

  useEffect(() => {
    setConsent(readConsent());
    function reopen(): void {
      clearConsent();
      setConsent(null);
    }
    window.addEventListener(CONSENT_RESET_EVENT, reopen);
    return () => window.removeEventListener(CONSENT_RESET_EVENT, reopen);
  }, []);

  if (id === null) return null;

  function choose(next: AnalyticsConsent): void {
    const wasGranted = readConsent() === "granted" || consent === "granted";
    writeConsent(next);
    setConsent(next);
    if (next === "denied" && wasGranted) window.location.reload();
  }

  return (
    <>
      {consent === "granted" && (
        <>
          <Script
            id="ga-init"
            strategy="afterInteractive"
            // `id` passed `measurementId`'s G-XXXX check, so it is safe to inline.
            dangerouslySetInnerHTML={{
              __html: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${id}');`,
            }}
          />
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${id}`}
            strategy="afterInteractive"
          />
        </>
      )}

      {consent === null && (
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
