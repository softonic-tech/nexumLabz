/**
 * The visitor's analytics-cookie choice.
 *
 * BASIC CONSENT: Google Analytics is not loaded AT ALL until the visitor
 * accepts — no tag, no cookieless pings — which is the reading of the EU
 * ePrivacy rules that needs no further legal argument. The cost is that a
 * visitor who declines (or ignores the banner) is invisible to GA.
 *
 * Stored in localStorage, per browser, like the age gate's answer. Every read
 * and write tolerates a storage that throws (private mode, blocked site data):
 * an unreadable choice is "not decided yet", so the banner simply asks again.
 */

export type AnalyticsConsent = "granted" | "denied";

const STORAGE_KEY = "nexum_analytics_consent_v1";

/** Fired by the footer's "cookie preferences" link to reopen the banner. */
export const CONSENT_RESET_EVENT = "nexum:analytics-consent-reset";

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
