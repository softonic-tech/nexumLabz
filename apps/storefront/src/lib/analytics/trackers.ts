import { z } from "zod";
import { currencyCodeSchema, nonNegativeMinorSchema } from "@nexum/contracts";
import { toDecimalString, type CurrencyCode, type Minor } from "@nexum/money";

import { measurementId, readConsent } from "./consent";
import type { AdAttribution } from "@nexum/contracts";

/**
 * The storefront's third-party measurement, in one place.
 *
 * - Google Analytics 4, the Meta (Facebook) pixel and the TikTok pixel set
 *   cookies, so they load ONLY after the visitor accepts the cookie banner
 *   (`components/analytics.tsx`). Before that, `window.gtag/fbq/ttq` do not
 *   exist and every call below is a no-op.
 * - Umami is cookieless, so it loads for everyone.
 *
 * Every id is a PUBLIC value baked in at build time (NEXT_PUBLIC_*) and
 * validated against its documented shape, because each one is interpolated
 * into an inline script.
 */

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    fbq?: (...args: unknown[]) => void;
    ttq?: { track: (event: string, data?: Record<string, unknown>) => void; page: () => void };
    umami?: { track: (event: string, data?: Record<string, unknown>) => void };
  }
}

function matching(raw: string | undefined, pattern: RegExp): string | null {
  const value = raw?.trim() ?? "";
  return pattern.test(value) ? value : null;
}

/** Meta pixel ids are 15–16 digits. */
export function metaPixelId(raw: string | undefined = process.env.NEXT_PUBLIC_META_PIXEL_ID): string | null {
  return matching(raw, /^\d{10,20}$/);
}

/** TikTok pixel ids are 20 upper-case alphanumerics. */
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
  return measurementId() !== null || metaPixelId() !== null || tiktokPixelId() !== null;
}

/** A shop event worth reporting to the ad and analytics platforms. */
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

const META_EVENT: Readonly<Record<ShopEvent["name"], string>> = {
  view_item: "ViewContent",
  add_to_cart: "AddToCart",
  begin_checkout: "InitiateCheckout",
  purchase: "Purchase",
};

const TIKTOK_EVENT: Readonly<Record<ShopEvent["name"], string>> = {
  view_item: "ViewContent",
  add_to_cart: "AddToCart",
  begin_checkout: "InitiateCheckout",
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

    window.fbq?.(
      "track",
      META_EVENT[event.name],
      {
        ...base,
        ...(item === null ? {} : { content_ids: [item.id], content_name: item.name, content_type: "product" }),
        ...(event.name === "begin_checkout" ? { num_items: event.quantity } : {}),
      },
      event.name === "purchase" ? { eventID: event.orderNumber } : undefined,
    );

    window.ttq?.track(TIKTOK_EVENT[event.name], {
      ...base,
      ...(item === null
        ? {}
        : { contents: [{ content_id: item.id, content_name: item.name, quantity: item.quantity }], content_type: "product" }),
      ...(event.name === "purchase" ? { event_id: event.orderNumber } : {}),
    });

    window.umami?.track(event.name, { ...base, ...(event.name === "purchase" ? { order: event.orderNumber } : {}) });
  } catch {
    // A tracker's own failure is not the shopper's problem.
  }
}

/** A client-side route change: GA4 records these itself; the pixels need telling. */
export function trackPageView(): void {
  if (typeof window === "undefined") return;
  try {
    window.fbq?.("track", "PageView");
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
