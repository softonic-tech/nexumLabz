"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { AGE_ACCEPTED_EVENT, hasAcceptedAgeGate } from "@/lib/age-gate";
import {
  CONSENT_DECIDED_EVENT,
  CONSENT_RESET_EVENT,
  clearConsent,
  measurementId,
  ALL_DENIED,
  ALL_GRANTED,
  readConsent,
  writeConsent,
  type ConsentChoice,
} from "@/lib/analytics/consent";
import {
  captureClickIds,
  consentTrackersConfigured,
  gtmContainerId,
  umamiScriptUrl,
  umamiWebsiteId,
} from "@/lib/analytics/trackers";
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
 * The banner asks about two purposes, analytics and marketing
 * (`lib/analytics/consent.ts`): "accept all", "reject all" with equal weight,
 * or "customize" for one switch per purpose, both off until switched on.
 *
 * A direct GA4 tag loads only once ANALYTICS is granted (basic consent). Once granted, GA4 loads and records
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
 * NO AD PIXEL IN THE SITE'S CODE. The TikTok pixel lives in the client's
 * Tag Manager container, which they manage, behind the consent signals this
 * banner sends (November 2026). The Meta pixel was removed earlier.
 *
 * Withdrawing a purpose that took effect on this page reloads it, the only
 * way to unload tags that are already running.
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
  const t = useTranslations("cookies");
  // undefined until mounted: storage is browser-only, and rendering the banner
  // on the server would flash it at visitors who already chose.
  const [consent, setConsent] = useState<ConsentChoice | null | undefined>(undefined);
  // The banner waits for the age gate: while the gate is open the page is
  // inert, so a banner over it covers the gate's button and cannot be clicked.
  const [ageAccepted, setAgeAccepted] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const [draft, setDraft] = useState<ConsentChoice>(ALL_DENIED);
  // Which purposes started tags on this page? Withdrawing one must reload to
  // unload them — including after the footer cleared the stored answer to
  // reopen the banner, which a storage read alone cannot see.
  const ran = useRef<ConsentChoice>(ALL_DENIED);

  useEffect(() => {
    captureClickIds();
    handleLanding();
    const stored = readConsent();
    if (stored !== null) ran.current = stored;
    setConsent(stored);
    setAgeAccepted(hasAcceptedAgeGate());
    function ageGateAccepted(): void {
      setAgeAccepted(true);
    }
    window.addEventListener(AGE_ACCEPTED_EVENT, ageGateAccepted);
    function reopen(): void {
      // Reopened from the footer: the switches start at the current answer.
      setDraft(readConsent() ?? ALL_DENIED);
      setCustomizing(false);
      clearConsent();
      setConsent(null);
    }
    window.addEventListener(CONSENT_RESET_EVENT, reopen);
    return () => {
      window.removeEventListener(CONSENT_RESET_EVENT, reopen);
      window.removeEventListener(AGE_ACCEPTED_EVENT, ageGateAccepted);
    };
  }, []);

  function choose(next: ConsentChoice): void {
    writeConsent(next);
    setConsent(next);
    // Keeping this visit's source is measurement: analytics consent.
    applyTrafficConsent(next.analytics);
    if (gtmId !== null) updateGoogleConsent(next);
    const withdrawn = (ran.current.analytics && !next.analytics) || (ran.current.marketing && !next.marketing);
    ran.current = {
      analytics: ran.current.analytics || next.analytics,
      marketing: ran.current.marketing || next.marketing,
    };
    window.dispatchEvent(new Event(CONSENT_DECIDED_EVENT));
    if (withdrawn) window.location.reload();
  }

  // Every id below passed its documented-shape check, so it is safe to inline.
  return (
    <>
      {umamiId !== null && (
        <Script src={umamiScriptUrl()} data-website-id={umamiId} strategy="afterInteractive" />
      )}

      {consent?.analytics === true && gaId !== null && (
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
          {customizing && (
            <fieldset className="cookie-banner__purposes">
              <legend className="sr-only">{t("customize")}</legend>
              <div className="cookie-banner__purpose">
                <input id="cookie-necessary" type="checkbox" checked disabled />
                <label htmlFor="cookie-necessary">
                  <b>{t("necessaryTitle")}</b> {t("necessaryText")}
                </label>
              </div>
              <div className="cookie-banner__purpose">
                <input
                  id="cookie-analytics"
                  type="checkbox"
                  checked={draft.analytics}
                  onChange={(event) => setDraft({ ...draft, analytics: event.target.checked })}
                />
                <label htmlFor="cookie-analytics">
                  <b>{t("analyticsTitle")}</b> {t("analyticsText")}
                </label>
              </div>
              <div className="cookie-banner__purpose">
                <input
                  id="cookie-marketing"
                  type="checkbox"
                  checked={draft.marketing}
                  onChange={(event) => setDraft({ ...draft, marketing: event.target.checked })}
                />
                <label htmlFor="cookie-marketing">
                  <b>{t("marketingTitle")}</b> {t("marketingText")}
                </label>
              </div>
            </fieldset>
          )}
          {/* Equal weight on purpose: refusing must be as easy as accepting. */}
          <div className="cookie-banner__actions">
            <button type="button" className="btn btn--primary btn--sm" onClick={() => choose(ALL_DENIED)}>
              {t("reject")}
            </button>
            {customizing ? (
              <button type="button" className="btn btn--primary btn--sm" onClick={() => choose(draft)}>
                {t("save")}
              </button>
            ) : (
              <button type="button" className="btn btn--primary btn--sm" onClick={() => setCustomizing(true)}>
                {t("customize")}
              </button>
            )}
            <button type="button" className="btn btn--primary btn--sm" onClick={() => choose(ALL_GRANTED)}>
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
