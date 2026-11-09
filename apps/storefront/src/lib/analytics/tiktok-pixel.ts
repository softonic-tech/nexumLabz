import { CONSENT_STORAGE_KEY } from "./consent";

/**
 * The TikTok pixel, in `<head>` on every page and behind the cookie banner.
 *
 * Re-added in November 2026 after the Tag Manager route proved unworkable for
 * the client. The pixel id is `NEXT_PUBLIC_TIKTOK_PIXEL_ID` (`tiktokPixelId`
 * in `trackers.ts`).
 *
 * TWO HALVES, deliberately:
 * - TikTok's own stub (`window.ttq`, a plain call queue) is defined on EVERY
 *   page by the head script. It makes no request and sets no cookie.
 * - `ttq.load(id)` — the call that fetches `events.js` and starts setting
 *   `_ttp` — runs ONLY with consent: in the head script for a returning
 *   visitor whose stored answer is "accept", or from the banner the moment a
 *   new visitor accepts (`loadTikTokPixel`).
 *
 * Because the stub exists for everyone, a `ttq.track` made before consent
 * would sit in its queue and be sent the instant the pixel loaded. Every
 * caller therefore checks consent first (`trackEvent`, `trackPageView`).
 */

const EVENTS_SCRIPT = "https://analytics.tiktok.com/i18n/pixel/events.js";

/**
 * The inline script the root layout server-renders into `<head>`.
 *
 * The stub is TikTok's published snippet, unchanged except that its trailing
 * `ttq.load(…); ttq.page();` is moved behind the stored-consent check.
 * `pixelId` must already have passed `tiktokPixelId`'s shape check; it is
 * JSON-encoded on the way in regardless.
 */
export function tiktokHeadScript(pixelId: string): string {
  return (
    "!function(w,d,t){" +
    'w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},' +
    `ttq.load=function(e,n){var r=${JSON.stringify(EVENTS_SCRIPT)},o=n&&n.partner;ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=r,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};n=d.createElement("script");n.type="text/javascript",n.async=!0,n.src=r+"?sdkid="+e+"&lib="+t;e=d.getElementsByTagName("script")[0];e.parentNode.insertBefore(n,e)};` +
    `try{if(w.localStorage.getItem(${JSON.stringify(CONSENT_STORAGE_KEY)})==='granted'){ttq.load(${JSON.stringify(pixelId)});ttq.page();}}catch(e){}` +
    "}(window,document,'ttq');"
  );
}

/** Has `events.js` been requested on this page already? */
export function tiktokPixelLoaded(): boolean {
  return document.querySelector(`script[src^="${EVENTS_SCRIPT}"]`) !== null;
}

/**
 * The banner's "accept": load the pixel and record the page the visitor is
 * on. Idempotent — a visitor who reopens the banner and accepts again on the
 * same page does not load it twice. A no-op without the head script's stub.
 */
export function loadTikTokPixel(pixelId: string): void {
  if (tiktokPixelLoaded()) return;
  window.ttq?.load(pixelId);
  window.ttq?.page();
}
