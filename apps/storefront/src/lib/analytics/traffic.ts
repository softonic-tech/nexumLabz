import { z } from "zod";
import { trafficSignalsSchema, type ClickIdKind, type TrafficSignals } from "@nexum/contracts";

import { accountOrigin } from "@/lib/account";
import { readConsent } from "./consent";

/**
 * TRAFFIC SOURCE CAPTURE (roadmap NX-20) — where a visitor came from, for the
 * admin's sales-by-source report.
 *
 * WHAT IS READ: the landing URL's `utm_source` / `utm_medium` / `utm_campaign`,
 * WHICH ad click id it carried (the kind only, never the id), the referring
 * HOST (never the full referrer URL) and the landing PATH (never its query
 * string). The API classifies these itself (`classifyTrafficSource`), so the
 * browser never names its own source.
 *
 * TWO USES, TWO CONSENT RULES:
 *  - THE VISIT COUNT (`POST /v1/visits`) is an anonymous per-day counter: no
 *    identifier is sent and nothing is written to the device, so every landing
 *    is counted, consent or not.
 *  - ATTRIBUTING AN ORDER joins these signals to a named customer, and keeping
 *    them across page loads means device storage — so both wait for the
 *    cookie banner's "accept", exactly like the ad ids in `trackers.ts`
 *    (`collectAdAttribution`). Until then the landing lives only in this
 *    module's memory, which a client-side navigation keeps and a reload drops.
 *    Accepting then keeps it for the session and 30 days; rejecting deletes
 *    every copy. Without consent the order is "unattributed" in the report.
 *
 * "LAST NON-DIRECT WINS": a landing with no signal (typed URL, bookmark) never
 * replaces a remembered source; a landing WITH a signal does. And a hop from
 * our OWN systems — the dashboard on its subdomain, the Whop payment page —
 * is not a landing at all, or "Back to the shop" would turn every TikTok
 * customer into a referral from app.nexumlabs.eu.
 */

const SESSION_KEY = "nexum_traffic_v1";
const PERSIST_KEY = "nexum_traffic_v1";
const PERSIST_MS = 30 * 24 * 60 * 60 * 1000;

const CLICK_ID_PARAMS: readonly ClickIdKind[] = ["gclid", "fbclid", "ttclid"];

/** The payment provider's hosted checkout: returning from it continues the visit. */
const PAYMENT_DOMAINS = ["whop.com"];

/**
 * Well-known crawlers and audit tools. A list, not a /bot/ pattern: "CUBOT" is
 * a phone brand, and dropping a real customer's landing is worse than counting
 * an obscure crawler.
 */
const BOT_PATTERN =
  /googlebot|bingbot|yandexbot|duckduckbot|baiduspider|applebot|petalbot|semrushbot|ahrefsbot|mj12bot|dotbot|headlesschrome|lighthouse|pagespeed/i;

const persistedSchema = z.object({ savedAt: z.number(), signals: trafficSignalsSchema }).strict();

/** This page load's landing, in memory only — see the consent note above. */
let landing: TrafficSignals | null = null;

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

/** `host` is `domain` or one of its subdomains. */
function onDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/**
 * A referrer that is the same visit, not a new landing: the shop's own domain
 * and every subdomain of it (the dashboard), the configured account origin if
 * it lives elsewhere, and the payment page.
 */
function isOwnHop(referrerHost: string, shopHost: string): boolean {
  const shopDomain = shopHost.startsWith("www.") ? shopHost.slice(4) : shopHost;
  if (onDomain(referrerHost, shopDomain)) return true;
  const account = accountOrigin();
  const accountHost = account === null ? null : hostOf(account);
  if (accountHost !== null && onDomain(referrerHost, accountHost)) return true;
  return PAYMENT_DOMAINS.some((domain) => onDomain(referrerHost, domain));
}

/**
 * The signals of one landing, or null when this load is not a landing at all
 * (it came from our own systems — see `isOwnHop`).
 */
export function readLandingSignals(href: string, referrer: string): TrafficSignals | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }

  const referrerHost = referrer === "" ? null : hostOf(referrer);
  if (referrerHost !== null && isOwnHop(referrerHost, url.hostname.toLowerCase())) return null;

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

/** A crawler or an automated browser, whose page loads are not visits. */
export function isLikelyBot(): boolean {
  try {
    return navigator.webdriver === true || BOT_PATTERN.test(navigator.userAgent);
  } catch {
    return false;
  }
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

/** Keep `signals` for the session and, when they carry a signal, for 30 days. Consent only. */
function keep(signals: TrafficSignals, now: number): void {
  try {
    if (hasSignal(signals) || readSession() === null) {
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(signals));
    }
    if (hasSignal(signals)) {
      window.localStorage.setItem(PERSIST_KEY, JSON.stringify({ savedAt: now, signals }));
    }
  } catch {
    // Storage blocked: the in-memory copy still labels this page's checkout.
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
 * as a visit, or null when this load is not a new landing (or is a bot).
 */
export function captureTraffic(
  href: string = window.location.href,
  referrer: string = document.referrer,
  now: number = Date.now(),
): TrafficSignals | null {
  if (!isNewNavigation() || isLikelyBot()) return null;
  const signals = readLandingSignals(href, referrer);
  if (signals === null) return null;

  if (hasSignal(signals) || landing === null) landing = signals;
  if (readConsent() === "granted") keep(signals, now);

  return signals;
}

/**
 * The visitor answered the cookie banner. Accepting keeps this visit's source
 * (session and 30 days); rejecting forgets every copy, memory included.
 */
export function applyTrafficConsent(granted: boolean, now: number = Date.now()): void {
  if (granted) {
    if (landing !== null) keep(landing, now);
    return;
  }
  landing = null;
  try {
    window.sessionStorage.removeItem(SESSION_KEY);
    window.localStorage.removeItem(PERSIST_KEY);
  } catch {
    // Nothing stored that could be removed.
  }
}

/**
 * The signals sent with checkout — ONLY with cookie consent, since they are
 * joined to the customer's order. This session's landing, else the source kept
 * from an earlier visit (within 30 days), else null: "unattributed".
 */
export function collectTrafficSignals(now: number = Date.now()): TrafficSignals | null {
  if (typeof window === "undefined" || readConsent() !== "granted") return null;
  const session = readSession();
  if (session !== null && hasSignal(session)) return session;
  if (landing !== null && hasSignal(landing)) return landing;
  return readPersisted(now) ?? session ?? landing;
}
