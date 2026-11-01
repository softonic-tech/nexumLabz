import { z } from "zod";
import { trafficSignalsSchema, type ClickIdKind, type TrafficSignals } from "@nexum/contracts";

import { readConsent } from "./consent";

/**
 * TRAFFIC SOURCE CAPTURE (roadmap NX-20) — where a visitor came from, for the
 * admin's sales-by-source report.
 *
 * WHAT IS READ: the landing URL's `utm_source` / `utm_medium` / `utm_campaign`,
 * WHICH ad click id it carried (the kind only, never the id), the referring
 * HOST (never the full referrer URL) and the landing PATH (never its query
 * string). Nothing here identifies a person; the API classifies these signals
 * itself (`classifyTrafficSource`), so the browser never names its own source.
 *
 * WHERE IT IS KEPT, and the consent line:
 *  - for the browser SESSION in `sessionStorage`, like the TikTok click id in
 *    `trackers.ts` — gone when the tab closes, read only to label this
 *    visit's own checkout;
 *  - for 30 DAYS in `localStorage` ONLY after the visitor accepted the cookie
 *    banner — so a customer who comes back a week later from a bookmark is
 *    still credited to the TikTok video that brought them. Rejecting the
 *    banner deletes it.
 *
 * "LAST NON-DIRECT WINS": a landing with no signal at all (typed URL, bookmark)
 * never overwrites a remembered source; any landing WITH a signal does.
 */

const SESSION_KEY = "nexum_traffic_v1";
const PERSIST_KEY = "nexum_traffic_v1";
const PERSIST_MS = 30 * 24 * 60 * 60 * 1000;

const CLICK_ID_PARAMS: readonly ClickIdKind[] = ["gclid", "fbclid", "ttclid"];

const persistedSchema = z.object({ savedAt: z.number(), signals: trafficSignalsSchema }).strict();

/** A URL parameter, trimmed, cut to the contract's length, or null when blank. */
function param(params: URLSearchParams, name: string, max: number): string | null {
  const value = params.get(name)?.trim() ?? "";
  return value === "" ? null : value.slice(0, max);
}

function hostOf(url: string): string | null {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === "" ? null : host;
  } catch {
    return null;
  }
}

/** `www.nexumlabs.eu` and `nexumlabs.eu` are the same site. */
function sameSite(a: string, b: string): boolean {
  const strip = (host: string): string => (host.startsWith("www.") ? host.slice(4) : host);
  return strip(a) === strip(b);
}

/**
 * The signals of one landing. Null when it is not a landing at all: a full
 * page load whose referrer is our own site (a new tab opened from the shop,
 * a language switch) is the same visit, not a new one.
 */
export function readLandingSignals(href: string, referrer: string): TrafficSignals | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }

  const referrerHost = referrer === "" ? null : hostOf(referrer);
  if (referrerHost !== null && sameSite(referrerHost, url.hostname.toLowerCase())) return null;

  const params = url.searchParams;
  const parsed = trafficSignalsSchema.safeParse({
    utmSource: param(params, "utm_source", 100),
    utmMedium: param(params, "utm_medium", 100),
    utmCampaign: param(params, "utm_campaign", 150),
    referrerHost,
    landingPath: url.pathname.slice(0, 500),
    clickId: CLICK_ID_PARAMS.find((name) => param(params, name, 500) !== null) ?? null,
  });
  return parsed.success ? parsed.data : null;
}

/** Any signal at all — false for a typed URL or a bookmark (DIRECT). */
export function hasSignal(signals: TrafficSignals): boolean {
  return (
    signals.utmSource !== null ||
    signals.utmMedium !== null ||
    signals.referrerHost !== null ||
    signals.clickId !== null
  );
}

function readSession(): TrafficSignals | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (raw === null) return null;
    const parsed = trafficSignalsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function readPersisted(now: number): TrafficSignals | null {
  try {
    const raw = window.localStorage.getItem(PERSIST_KEY);
    if (raw === null) return null;
    const parsed = persistedSchema.safeParse(JSON.parse(raw));
    if (!parsed.success || now - parsed.data.savedAt > PERSIST_MS) {
      window.localStorage.removeItem(PERSIST_KEY);
      return null;
    }
    return parsed.data.signals;
  } catch {
    return null;
  }
}

function persist(signals: TrafficSignals, now: number): void {
  try {
    window.localStorage.setItem(PERSIST_KEY, JSON.stringify({ savedAt: now, signals }));
  } catch {
    // Storage blocked: the session copy still labels this visit.
  }
}

/**
 * Was this page load a NEW navigation? A reload or a back/forward step
 * re-presents the original referrer and URL, and must not count twice. An
 * environment without the Navigation Timing entry is treated as a navigation.
 */
export function isNewNavigation(): boolean {
  try {
    const [entry] = performance.getEntriesByType("navigation");
    if (entry === undefined || !("type" in entry)) return true;
    return entry.type !== "reload" && entry.type !== "back_forward";
  } catch {
    return true;
  }
}

/**
 * Handle this page load as a possible landing. Returns the signals to report
 * as a visit, or null when this load is not a new landing.
 */
export function captureTraffic(
  href: string = window.location.href,
  referrer: string = document.referrer,
  now: number = Date.now(),
): TrafficSignals | null {
  if (!isNewNavigation()) return null;
  const signals = readLandingSignals(href, referrer);
  if (signals === null) return null;

  if (hasSignal(signals) || readSession() === null) {
    try {
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(signals));
    } catch {
      // Storage blocked: nothing remembered, the visit is still counted.
    }
  }
  if (hasSignal(signals) && readConsent() === "granted") persist(signals, now);

  return signals;
}

/**
 * The visitor answered the cookie banner. Accepting keeps this session's
 * source for 30 days; rejecting deletes any kept copy.
 */
export function applyTrafficConsent(granted: boolean, now: number = Date.now()): void {
  if (!granted) {
    try {
      window.localStorage.removeItem(PERSIST_KEY);
    } catch {
      // Nothing to remove.
    }
    return;
  }
  const session = readSession();
  if (session !== null && hasSignal(session)) persist(session, now);
}

/**
 * The signals sent with checkout: this session's landing, else the source
 * kept from an earlier visit (only with consent, only within 30 days), else
 * null — "unattributed" in the report.
 */
export function collectTrafficSignals(now: number = Date.now()): TrafficSignals | null {
  if (typeof window === "undefined") return null;
  const session = readSession();
  if (session !== null && hasSignal(session)) return session;
  const persisted = readConsent() === "granted" ? readPersisted(now) : null;
  return persisted ?? session;
}
