import { z } from "zod";
import { currencyCodeSchema, nonNegativeMinorSchema } from "@nexum/contracts";
import { toDecimalString, type CurrencyCode, type Minor } from "@nexum/money";

import { measurementId, readConsent } from "./consent";
import type { AdAttribution } from "@nexum/contracts";

/**
 * The storefront's third-party measurement, in one place.
 *
 * - Google Analytics 4 sets cookies, so it loads ONLY after the visitor accepts
 *   the cookie banner (`components/analytics.tsx`). Before that, `window.gtag`
 *   does not exist and every call below is a no-op.
 * - Google Tag Manager (`NEXT_PUBLIC_GTM_ID`) is the client's own container. It
 *   is on every page under Consent Mode v2 (`google-consent.ts`), and shop
 *   events reach it as GA4-format ecommerce pushes on `window.dataLayer`.
 * - The TikTok pixel (`NEXT_PUBLIC_TIKTOK_PIXEL_ID`) is in `<head>` on every
 *   page, but only TikTok's call-queue stub runs before consent; the pixel
 *   itself loads on "accept" (`tiktok-pixel.ts`). Its events below are sent
 *   only with consent, so nothing queued before it reaches TikTok later.
 * - The Meta pixel was removed at the client's request (November 2026).
 * - Umami is cookieless, so it loads for everyone.
 *
 * Every id is a PUBLIC value baked in at build time (NEXT_PUBLIC_*) and
 * validated against its documented shape, because each one is interpolated
 * into an inline script.
 */

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
    ttq?: {
      load: (pixelId: string) => void;
      page: () => void;
      track: (event: string, data?: Record<string, unknown>) => void;
    };
    umami?: { track: (event: string, data?: Record<string, unknown>) => void };
  }
}

function matching(raw: string | undefined, pattern: RegExp): string | null {
  const value = raw?.trim() ?? "";
  return pattern.test(value) ? value : null;
}

/** Google Tag Manager container ids look like `GTM-KCDK35KC`. */
export function gtmContainerId(raw: string | undefined = process.env.NEXT_PUBLIC_GTM_ID): string | null {
  return matching(raw, /^GTM-[A-Z0-9]{4,12}$/);
}

/** TikTok pixel ids are 20 upper-case alphanumerics (e.g. `DBP2DK3C77U4J2JR62UG`). */
export function tiktokPixelId(raw: string | undefined = process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID): string | null {
  return matching(raw, /^[A-Z0-9]{16,24}$/);
}

/** Umami website ids are UUIDs. */
export function umamiWebsiteId(raw: string | undefined = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID): string | null {
  return matching(raw, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
}

/** Umami Cloud unless self-hosted; https only. */
export function umamiScriptUrl(raw: string | undefined = process.env.NEXT_PUBLIC_UMAMI_SCRIPT_URL): string {
  const value = raw?.trim() ?? "";
  return /^https:\/\/[^\s"'<>]+$/.test(value) ? value : "https://cloud.umami.is/script.js";
}

/**
 * Is any tracker that SETS COOKIES configured? Only then is there a choice to
 * ask about (the banner) or revisit (the footer's preferences control). A plain
 * module, not the client component's, so the server-rendered footer can call it.
 */
export function consentTrackersConfigured(): boolean {
  return measurementId() !== null || gtmContainerId() !== null || tiktokPixelId() !== null;
}

/** A shop event worth reporting to the analytics platforms. */
export type ShopEvent =
  | {
      readonly name: "view_item" | "add_to_cart";
      readonly id: string;
      readonly itemName: string;
      readonly value: Minor;
      readonly currency: CurrencyCode;
      readonly quantity: number;
    }
  | {
      readonly name: "begin_checkout";
      readonly value: Minor;
      readonly currency: CurrencyCode;
      readonly quantity: number;
    }
  | {
      readonly name: "purchase";
      /** Doubles as the dedup key for a future server-side conversion. */
      readonly orderNumber: string;
      readonly value: Minor;
      readonly currency: CurrencyCode;
    };

const TIKTOK_EVENT: Readonly<Record<ShopEvent["name"], string>> = {
  view_item: "ViewContent",
  add_to_cart: "AddToCart",
  begin_checkout: "InitiateCheckout",
  // The server-side Events API reports the same name with the same event_id
  // (apps/api/src/modules/ads/ad-conversions.ts), so TikTok counts it once.
  purchase: "CompletePayment",
};

/**
 * Report one shop event to every tracker the visitor allowed. Values cross to
 * the platforms in MAJOR units (they want 64.99, not 6499), converted through
 * `@nexum/money` only. Never throws: measurement must not break a purchase.
 */
export function trackEvent(event: ShopEvent): void {
  if (typeof window === "undefined") return;
  try {
    const value = Number(toDecimalString(event.value, event.currency));
    const base = { value, currency: event.currency };
    const item = "id" in event ? { id: event.id, name: event.itemName, quantity: event.quantity } : null;

    window.gtag?.("event", event.name, {
      ...base,
      ...(event.name === "purchase" ? { transaction_id: event.orderNumber } : {}),
      ...(item === null ? {} : { items: [{ item_id: item.id, item_name: item.name, quantity: item.quantity }] }),
    });

    pushToDataLayer(event, value, item);

    if (readConsent() === "granted") {
      window.ttq?.track(TIKTOK_EVENT[event.name], {
        ...base,
        ...(item === null
          ? {}
          : { contents: [{ content_id: item.id, content_name: item.name, quantity: item.quantity }], content_type: "product" }),
        ...(event.name === "purchase" ? { event_id: event.orderNumber } : {}),
      });
    }

    window.umami?.track(event.name, { ...base, ...(event.name === "purchase" ? { order: event.orderNumber } : {}) });
  } catch {
    // A tracker's own failure is not the shopper's problem.
  }
}

/**
 * The same event for the Tag Manager container, in GA4's ecommerce shape so
 * the client's tags can use the standard "ecommerce" variables. `ecommerce:
 * null` first is Google's documented reset: without it, fields from the
 * previous push leak into this one.
 *
 * PUSHED WHATEVER THE BANNER SAID. Under Consent Mode the container's Google
 * tags read the consent state themselves and, when it is denied, send only a
 * cookieless ping — which is what lets Google model the conversions of
 * visitors who declined. Gating the push here as well would throw that away.
 */
function pushToDataLayer(
  event: ShopEvent,
  value: number,
  item: { readonly id: string; readonly name: string; readonly quantity: number } | null,
): void {
  if (gtmContainerId() === null) return;
  window.dataLayer = window.dataLayer ?? [];
  window.dataLayer.push({ ecommerce: null });
  window.dataLayer.push({
    event: event.name,
    ecommerce: {
      currency: event.currency,
      value,
      ...(event.name === "purchase" ? { transaction_id: event.orderNumber } : {}),
      ...(item === null ? {} : { items: [{ item_id: item.id, item_name: item.name, quantity: item.quantity }] }),
    },
  });
}

/**
 * A client-side route change. GA4 and Tag Manager see these themselves; the
 * TikTok pixel records only the page it loaded on, so it needs telling.
 */
export function trackPageView(): void {
  if (typeof window === "undefined" || readConsent() !== "granted") return;
  try {
    window.ttq?.page();
  } catch {
    // As above.
  }
}

// ---------------------------------------------------------------------------
// Purchase hand-off across the payment provider's redirect.
// ---------------------------------------------------------------------------

const PENDING_PURCHASE_KEY = "nexum_pending_purchase_v1";
const REPORTED_PURCHASE_PREFIX = "nexum_purchase_reported_v1:";

const pendingPurchaseSchema = z.object({
  orderNumber: z.string().min(1),
  value: nonNegativeMinorSchema,
  currency: currencyCodeSchema,
});

/**
 * Remember the order's total when the shopper leaves for the payment page:
 * the "payment confirmed" page only learns the order NUMBER from the API, and
 * Purchase needs a value.
 */
export function rememberPendingPurchase(orderNumber: string, value: Minor, currency: CurrencyCode): void {
  try {
    window.sessionStorage.setItem(
      PENDING_PURCHASE_KEY,
      JSON.stringify({ orderNumber, value, currency }),
    );
  } catch {
    // Unpersisted: the purchase simply goes unreported client-side.
  }
}

/**
 * Report a confirmed purchase ONCE per order and browser — reloading the
 * confirmation page must not count the sale twice. The stored total is parsed,
 * not trusted: it came back out of browser storage.
 */
export function reportConfirmedPurchase(orderNumber: string): void {
  try {
    if (window.localStorage.getItem(REPORTED_PURCHASE_PREFIX + orderNumber) === "1") return;
    const raw = window.sessionStorage.getItem(PENDING_PURCHASE_KEY);
    if (raw === null) return;
    const pending = pendingPurchaseSchema.safeParse(JSON.parse(raw));
    if (!pending.success || pending.data.orderNumber !== orderNumber) return;
    trackEvent({ name: "purchase", orderNumber, value: pending.data.value, currency: pending.data.currency });
    window.localStorage.setItem(REPORTED_PURCHASE_PREFIX + orderNumber, "1");
    window.sessionStorage.removeItem(PENDING_PURCHASE_KEY);
  } catch {
    // Storage unavailable or malformed: nothing reported, nothing broken.
  }
}

// ---------------------------------------------------------------------------
// Server-side conversion hand-off (Meta Conversions API, TikTok Events API).
// ---------------------------------------------------------------------------

const TTCLID_KEY = "nexum_ttclid_v1";

/**
 * Keep TikTok's click id from the landing URL for this browser session. Stored
 * locally only; it leaves the browser solely inside `collectAdAttribution`,
 * which requires consent.
 */
export function captureClickIds(search: string = window.location.search): void {
  try {
    const ttclid = new URLSearchParams(search).get("ttclid");
    if (ttclid !== null && ttclid.trim() !== "") window.sessionStorage.setItem(TTCLID_KEY, ttclid.trim().slice(0, 500));
  } catch {
    // Storage unavailable: nothing captured.
  }
}

function cookie(name: string): string | null {
  const match = document.cookie.split("; ").find((entry) => entry.startsWith(`${name}=`));
  if (match === undefined) return null;
  const value = decodeURIComponent(match.slice(name.length + 1)).trim();
  return value === "" ? null : value.slice(0, 200);
}

/**
 * The ad-platform ids sent with checkout so the API can report the purchase
 * server-side — ONLY when the visitor accepted marketing cookies. Null
 * otherwise, and the API then reports nothing about the order.
 */
export function collectAdAttribution(): AdAttribution | null {
  if (typeof window === "undefined" || readConsent() !== "granted") return null;
  let ttclid: string | null = null;
  try {
    ttclid = window.sessionStorage.getItem(TTCLID_KEY);
  } catch {
    ttclid = null;
  }
  return {
    fbp: cookie("_fbp"),
    fbc: cookie("_fbc")?.slice(0, 500) ?? null,
    ttp: cookie("_ttp"),
    ttclid,
    sourceUrl: `${window.location.origin}${window.location.pathname}`.slice(0, 1000),
  };
}
