/**
 * The visitor's cookie choice, in two purposes the banner asks about
 * separately (November 2026, at the client's request):
 *
 * - `analytics` — measuring how the site is used: GA4's cookies, and the
 *   first-party note of where the visit came from (`traffic.ts`).
 * - `marketing` — advertising: the ad platforms' cookies (the TikTok pixel and
 *   Google Ads in the client's Tag Manager container) and the ids the API uses
 *   to report a purchase server-side (`collectAdAttribution`).
 *
 * Consumers:
 * - The Tag Manager container runs Google Consent Mode v2 ADVANCED
 *   (`google-consent.ts`): `analytics` drives `analytics_storage`, `marketing`
 *   drives `ad_storage`, `ad_user_data` and `ad_personalization`.
 * - A direct GA4 tag (`NEXT_PUBLIC_GA_MEASUREMENT_ID`, unset in production)
 *   keeps BASIC consent: it is not loaded until `analytics` is granted.
 *
 * Stored in localStorage, per browser, like the age gate's answer. Every read
 * and write tolerates a storage that throws (private mode, blocked site data):
 * an unreadable choice is "not decided yet", so the banner simply asks again.
 */

export interface ConsentChoice {
  readonly analytics: boolean;
  readonly marketing: boolean;
}

export const ALL_GRANTED: ConsentChoice = { analytics: true, marketing: true };
export const ALL_DENIED: ConsentChoice = { analytics: false, marketing: false };

/**
 * Exported for the Tag Manager head script, which reads it before hydration.
 * The value is JSON: `{"analytics":true,"marketing":false}`.
 */
export const CONSENT_STORAGE_KEY = "nexum_consent_v2";

/**
 * The single accept/reject answer the banner stored before the choice was
 * split. Still honoured — "granted" was consent to both purposes — so a
 * returning visitor is not asked again; replaced on their next answer.
 */
export const LEGACY_CONSENT_STORAGE_KEY = "nexum_analytics_consent_v1";

/** Fired by the footer's "cookie preferences" link to reopen the banner. */
export const CONSENT_RESET_EVENT = "nexum:analytics-consent-reset";

/**
 * Fired by the banner once the visitor answers it. The welcome-offer popup
 * waits for it: a modal opened over an unanswered banner makes the banner
 * inert, and a visitor who cannot answer it is invisible to GA4 and the
 * TikTok pixel.
 */
export const CONSENT_DECIDED_EVENT = "nexum:analytics-consent-decided";

/** Parse a stored choice. Anything but the exact shape is "not decided". */
export function parseConsent(raw: string | null): ConsentChoice | null {
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const { analytics, marketing } = value as Record<string, unknown>;
    if (typeof analytics !== "boolean" || typeof marketing !== "boolean") return null;
    return { analytics, marketing };
  } catch {
    return null;
  }
}

export function readConsent(): ConsentChoice | null {
  try {
    const current = parseConsent(window.localStorage.getItem(CONSENT_STORAGE_KEY));
    if (current !== null) return current;
    const legacy = window.localStorage.getItem(LEGACY_CONSENT_STORAGE_KEY);
    if (legacy === "granted") return ALL_GRANTED;
    if (legacy === "denied") return ALL_DENIED;
    return null;
  } catch {
    return null;
  }
}

/** Has the visitor granted this purpose? False until they answer. */
export function hasConsent(purpose: keyof ConsentChoice): boolean {
  return readConsent()?.[purpose] === true;
}

export function writeConsent(consent: ConsentChoice): void {
  try {
    window.localStorage.setItem(
      CONSENT_STORAGE_KEY,
      JSON.stringify({ analytics: consent.analytics, marketing: consent.marketing }),
    );
    window.localStorage.removeItem(LEGACY_CONSENT_STORAGE_KEY);
  } catch {
    // Unpersisted: the choice holds for this page view and is asked again later.
  }
}

export function clearConsent(): void {
  try {
    window.localStorage.removeItem(CONSENT_STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_CONSENT_STORAGE_KEY);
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
