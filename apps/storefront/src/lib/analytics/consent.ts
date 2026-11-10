/**
 * The visitor's analytics-cookie choice.
 *
 * Two consumers read it differently:
 * - The client's Tag Manager container runs Google Consent Mode v2 ADVANCED
 *   (`google-consent.ts`): it is always on the page, and this choice decides
 *   whether its tags may use cookies.
 * - A direct GA4 tag (`NEXT_PUBLIC_GA_MEASUREMENT_ID`, unset in production)
 *   keeps BASIC consent: it is not loaded at all until the visitor accepts.
 *
 * Stored in localStorage, per browser, like the age gate's answer. Every read
 * and write tolerates a storage that throws (private mode, blocked site data):
 * an unreadable choice is "not decided yet", so the banner simply asks again.
 */

export type AnalyticsConsent = "granted" | "denied";

/** Exported for the Tag Manager head script, which reads it before hydration. */
export const CONSENT_STORAGE_KEY = "nexum_analytics_consent_v1";
const STORAGE_KEY = CONSENT_STORAGE_KEY;

/** Fired by the footer's "cookie preferences" link to reopen the banner. */
export const CONSENT_RESET_EVENT = "nexum:analytics-consent-reset";

/**
 * Fired by the banner once the visitor answers it. The welcome-offer popup
 * waits for it: a modal opened over an unanswered banner makes the banner
 * inert, and a visitor who cannot press "accept" is invisible to GA4 and the
 * TikTok pixel.
 */
export const CONSENT_DECIDED_EVENT = "nexum:analytics-consent-decided";

export function readConsent(): AnalyticsConsent | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === "granted" || value === "denied" ? value : null;
  } catch {
    return null;
  }
}

export function writeConsent(consent: AnalyticsConsent): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, consent);
  } catch {
    // Unpersisted: the choice holds for this page view and is asked again later.
  }
}

export function clearConsent(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing stored that could be cleared.
  }
}

/**
 * The configured GA4 measurement id, or null. Validated rather than trusted:
 * it is interpolated into an inline script, so only the documented `G-XXXX`
 * shape is ever accepted.
 */
export function measurementId(raw: string | undefined = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID): string | null {
  const value = raw?.trim() ?? "";
  return /^G-[A-Z0-9]{4,20}$/.test(value) ? value : null;
}
