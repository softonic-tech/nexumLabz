import { CONSENT_STORAGE_KEY, LEGACY_CONSENT_STORAGE_KEY, type ConsentChoice } from "./consent";

/**
 * Google Consent Mode v2, ADVANCED: the Tag Manager container is on every page
 * from the first byte, and these consent signals decide what it may do.
 *
 * THERE IS NO COOKIE BANNER (client request, November 2026), so consent is
 * GRANTED by default. A visitor who answered the banner before it was removed
 * keeps that answer — a stored "reject" is applied over the default.
 *
 * - ANALYTICS drives `analytics_storage`; MARKETING drives `ad_storage`,
 *   `ad_user_data` and `ad_personalization`.
 * - Google's tags honour these signals by themselves. A NON-Google tag added
 *   to the container (the TikTok pixel) honours them only through GTM's
 *   consent checks in the container, which belongs to whoever manages it.
 */

type Signal = "granted" | "denied";

type ConsentState = Readonly<Record<
  "ad_storage" | "analytics_storage" | "ad_user_data" | "ad_personalization",
  Signal
>>;

function signal(granted: boolean): Signal {
  return granted ? "granted" : "denied";
}

/** The four Consent Mode v2 signals for a banner answer. */
export function consentState(choice: ConsentChoice): ConsentState {
  return {
    ad_storage: signal(choice.marketing),
    analytics_storage: signal(choice.analytics),
    ad_user_data: signal(choice.marketing),
    ad_personalization: signal(choice.marketing),
  };
}

const GRANTED = consentState({ analytics: true, marketing: true });

/**
 * The inline script the root layout server-renders into `<head>`.
 *
 * ONE script, in this order, because the order is the whole contract: the
 * consent DEFAULT must be on the dataLayer before `gtm.js` reads it, and a
 * returning visitor's stored answer is applied in the same tick, so their
 * first page view already carries it.
 *
 * Plain `<script>` in the server HTML rather than a client effect: it runs
 * before hydration, and it is what Google's "Test your website" check looks
 * for. The full `gtm.js?id=…` URL is written out literally for that reason.
 *
 * `containerId` must already have passed `gtmContainerId`'s shape check; every
 * value is still JSON-encoded on the way in, so nothing here is interpolated raw.
 *
 * There is deliberately no `<noscript>` iframe: that fallback ignores Consent
 * Mode entirely, so it would track a visitor who once refused.
 */
export function gtmHeadScript(containerId: string): string {
  const src = `https://www.googletagmanager.com/gtm.js?id=${containerId}`;
  return (
    "(function(w,d){" +
    "w.dataLayer=w.dataLayer||[];" +
    // gtag.js reads a command only as an Arguments object, never as an array.
    "function g(){w.dataLayer.push(arguments);}" +
    `g('consent','default',${JSON.stringify(GRANTED)});` +
    "g('set','ads_data_redaction',true);" +
    // A returning visitor's stored answer (the current JSON shape, else the
    // pre-split single answer), mapped as `consentState` maps it. Nothing is
    // pushed for an all-granted answer: the default already says so.
    "try{var s=w.localStorage,c=null,r=s.getItem(" + JSON.stringify(CONSENT_STORAGE_KEY) + ");" +
    "if(r){c=JSON.parse(r);}else{r=s.getItem(" + JSON.stringify(LEGACY_CONSENT_STORAGE_KEY) + ");" +
    "if(r==='denied'){c={analytics:false,marketing:false};}}" +
    "if(c&&(c.analytics!==true||c.marketing!==true)){" +
    "var a=c.analytics===true?'granted':'denied',m=c.marketing===true?'granted':'denied';" +
    "g('consent','update',{ad_storage:m,analytics_storage:a,ad_user_data:m,ad_personalization:m});}" +
    "}catch(e){}" +
    "w.dataLayer.push({'gtm.start':new Date().getTime(),event:'gtm.js'});" +
    "var j=d.createElement('script');j.async=true;" +
    `j.src=${JSON.stringify(src)};` +
    "(d.head||d.documentElement).appendChild(j);" +
    "})(window,document);"
  );
}
