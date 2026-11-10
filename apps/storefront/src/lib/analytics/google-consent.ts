import { CONSENT_STORAGE_KEY } from "./consent";

/**
 * Google Consent Mode v2, ADVANCED: the Tag Manager container is on every page
 * from the first byte, and the cookie banner decides what it may do.
 *
 * The client chose this over loading the container only after "accept"
 * (November 2026): Google's own installation check could not see a tag that
 * waited for a click, and Google Ads needs the consent signals to model
 * conversions from visitors who said no.
 *
 * WHAT THAT MEANS IN PRACTICE:
 * - Before any choice, and after "reject", every storage type below is
 *   DENIED. Google's own tags then set no cookies and send only cookieless
 *   pings; `ads_data_redaction` also strips ad click ids from them.
 * - "Accept" updates all four to GRANTED, on the page, without a reload.
 * - Google's tags honour these signals by themselves. A NON-Google tag added
 *   to the container (a Meta pixel, say) does NOT — it must be given GTM's
 *   consent checks ("Require additional consent: ad_storage") in the
 *   container, or it fires without consent. That is container configuration,
 *   not code, and it belongs to whoever manages the container.
 */

type ConsentState = Readonly<Record<
  "ad_storage" | "analytics_storage" | "ad_user_data" | "ad_personalization",
  "granted" | "denied"
>>;

const DENIED: ConsentState = {
  ad_storage: "denied",
  analytics_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
};

const GRANTED: ConsentState = {
  ad_storage: "granted",
  analytics_storage: "granted",
  ad_user_data: "granted",
  ad_personalization: "granted",
};

/**
 * The inline script the root layout server-renders into `<head>`.
 *
 * ONE script, in this order, because the order is the whole contract: the
 * consent DEFAULT must be on the dataLayer before `gtm.js` reads it, and a
 * returning visitor's stored "accept" is applied in the same tick, so their
 * first page view is not counted as a denied one.
 *
 * Plain `<script>` in the server HTML rather than a client effect: it runs
 * before hydration, and it is what Google's "Test your website" check looks
 * for. The full `gtm.js?id=…` URL is written out literally for that reason.
 *
 * `containerId` must already have passed `gtmContainerId`'s shape check; every
 * value is still JSON-encoded on the way in, so nothing here is interpolated raw.
 *
 * There is deliberately no `<noscript>` iframe: without JavaScript there is no
 * banner, and that fallback ignores Consent Mode entirely.
 */
export function gtmHeadScript(containerId: string): string {
  const src = `https://www.googletagmanager.com/gtm.js?id=${containerId}`;
  return (
    "(function(w,d){" +
    "w.dataLayer=w.dataLayer||[];" +
    // gtag.js reads a command only as an Arguments object, never as an array.
    "function g(){w.dataLayer.push(arguments);}" +
    `g('consent','default',${JSON.stringify(DENIED)});` +
    "g('set','ads_data_redaction',true);" +
    `try{if(w.localStorage.getItem(${JSON.stringify(CONSENT_STORAGE_KEY)})==='granted'){g('consent','update',${JSON.stringify(GRANTED)});}}catch(e){}` +
    "w.dataLayer.push({'gtm.start':new Date().getTime(),event:'gtm.js'});" +
    "var j=d.createElement('script');j.async=true;" +
    `j.src=${JSON.stringify(src)};` +
    "(d.head||d.documentElement).appendChild(j);" +
    "})(window,document);"
  );
}

/**
 * Tell the container about the banner's answer. A no-op until the head
 * script has created the dataLayer, which it always has when a container is
 * configured.
 */
export function updateGoogleConsent(granted: boolean): void {
  pushConsentCommand("consent", "update", granted ? GRANTED : DENIED);
  // A trigger for the container's NON-Google tags. GTM does not re-run a tag
  // that was held back for missing consent once consent arrives, so a TikTok
  // pixel blocked on page load needs an event to fire on when the visitor
  // accepts on that same page. Pushed after the update, so a tag fired by it
  // already sees the new state. (A returning visitor's stored answer is
  // applied in the head script before `gtm.js`, so their page loads need none.)
  window.dataLayer?.push({ event: CONSENT_UPDATE_EVENT, cookie_consent: granted ? "granted" : "denied" });
}

/** The dataLayer event the banner's answer pushes — a GTM Custom Event trigger name. */
export const CONSENT_UPDATE_EVENT = "cookie_consent_update";

/**
 * gtag.js ignores a command pushed as an array; it must be the function's own
 * `arguments` object — the same reason Google's snippet defines `gtag` this way.
 * A global `window.gtag` is deliberately NOT defined: `trackEvent` would then
 * send GA4-style events for a direct GA4 tag that may not exist.
 */
function pushConsentCommand(...command: unknown[]): void {
  if (command.length === 0) return;
  // eslint-disable-next-line prefer-rest-params -- see above: an Arguments object is required
  window.dataLayer?.push(arguments);
}
