import { z } from "zod";
import { currencyCodeSchema, nonNegativeMinorSchema } from "@nexum/contracts";
import { analyticsCategoryName } from "@nexum/contracts";
import type { AdAttribution, Cart, Locale, PublicProduct } from "@nexum/contracts";
import { multiply, sum, toDecimalString, type CurrencyCode, type Minor } from "@nexum/money";

import { primaryVariant, productName, variantLabel } from "@/lib/catalog/view";

import { hasConsent, measurementId } from "./consent";

/**
 * The storefront's third-party measurement, in one place.
 *
 * ONE SOURCE OF EVENTS: the dataLayer. Every shop and account event is pushed
 * there in GA4's recommended ecommerce shape, plus the fields a TikTok pixel
 * tag needs, and the client's Tag Manager container (`NEXT_PUBLIC_GTM_ID`)
 * routes them to GA4, Google Ads and the TikTok pixel. The site itself loads
 * NO ad pixel (November 2026: the client manages TikTok entirely in GTM); the
 * container decides what fires, under the Consent Mode signals the cookie
 * banner sets (`google-consent.ts`).
 *
 * - A direct GA4 tag (`NEXT_PUBLIC_GA_MEASUREMENT_ID`, unset in production)
 *   still receives the same events through `window.gtag` when it exists.
 * - Umami is cookieless, so it loads for everyone and gets a value summary.
 *
 * Every id is a PUBLIC value baked in at build time (NEXT_PUBLIC_*) and
 * validated against its documented shape, because each one is interpolated
 * into an inline script.
 */

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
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
  return measurementId() !== null || gtmContainerId() !== null;
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

/**
 * One product line as the analytics platforms see it.
 *
 * `id` IS THE VARIANT'S SKU, on every event, so a product keeps one id from
 * view to purchase — and it is the `content_id` the TikTok catalog must use.
 * A pack in the cart is its component lines (that is what the cart and the
 * order hold); only the pack's own page reports the pack's SKU.
 */
export interface AnalyticsItem {
  readonly id: string;
  readonly name: string;
  readonly variant: string | null;
  /**
   * The product's primary category, named ONE way in every language and on
   * every event (`analyticsCategoryName`) — the same name the API's
   * server-side purchase report sends. Null for a product in no category.
   */
  readonly category: string | null;
  /** Unit price, gross, minor units. */
  readonly price: Minor;
  readonly quantity: number;
}

interface EcommerceFields {
  readonly items: readonly AnalyticsItem[];
  readonly value: Minor;
  readonly currency: CurrencyCode;
}

/** A shop event worth reporting. Each fires only when its action really happened. */
export type ShopEvent =
  | (EcommerceFields & {
      readonly name: "view_item" | "add_to_cart" | "remove_from_cart" | "view_cart" | "begin_checkout";
    })
  | (EcommerceFields & {
      /** Fired by the "pay" button once the order exists, just before the redirect to payment. */
      readonly name: "add_shipping_info";
      readonly shippingTier: string;
    })
  | (EcommerceFields & {
      /** Only after the API confirmed the order PAID (signature-verified webhook). */
      readonly name: "purchase";
      /** The order number: GA4's transaction_id, and the event_id a server-side event dedupes on. */
      readonly transactionId: string;
      readonly shipping: Minor;
    });

/** An account event: fired after the API accepted the sign-up or sign-in. */
export interface AccountEvent {
  readonly name: "sign_up" | "login";
  readonly method: string;
}

/** Report an account event. Never throws. */
export function trackAccountEvent(event: AccountEvent): void {
  if (typeof window === "undefined") return;
  try {
    pushToDataLayer({ event: event.name, event_id: newEventId(), method: event.method });
    window.gtag?.("event", event.name, { method: event.method });
    window.umami?.track(event.name, { method: event.method });
  } catch {
    // As in `trackEvent`.
  }
}

const ITEM_MAX = 200;

type CartLine = Cart["items"][number];

/** One cart line as an analytics item; `quantity` defaults to the line's own. */
export function cartLineItem(line: CartLine, quantity: number = line.quantity): AnalyticsItem {
  return {
    id: line.sku,
    name: line.name,
    variant: line.variantName,
    category: line.category,
    price: line.unitPriceGross,
    quantity,
  };
}

/** The cart's lines as analytics items, in cart order. */
export function cartItems(cart: Cart): AnalyticsItem[] {
  return cart.items.slice(0, ITEM_MAX).map((line) => cartLineItem(line));
}

/**
 * add_to_cart / remove_from_cart for a set of lines. Nothing is reported for
 * an empty set — an action that moved nothing is not an event.
 */
export function trackCartChange(
  name: "add_to_cart" | "remove_from_cart",
  items: readonly AnalyticsItem[],
  currency: CurrencyCode,
): void {
  if (items.length === 0) return;
  trackEvent({ name, items, value: itemsValue(items), currency });
}

/**
 * view_item for a product page, priced at the product's lead variant — what
 * the page leads with, not a later pick. A pack page reports the pack's own
 * SKU. Nothing is reported for a product with no variant to show.
 */
export function trackProductView(product: PublicProduct, locale: Locale): void {
  const lead = primaryVariant(product);
  if (lead === undefined) return;
  const first = product.categories[0];
  const item: AnalyticsItem = {
    id: lead.sku,
    name: productName(product, locale),
    variant: variantLabel(lead, locale),
    category: first === undefined ? null : analyticsCategoryName(first),
    price: lead.price.gross,
    quantity: 1,
  };
  trackEvent({ name: "view_item", items: [item], value: lead.price.gross, currency: lead.price.currency });
}

/** The value of a set of items: unit price × quantity, summed. */
export function itemsValue(items: readonly AnalyticsItem[]): Minor {
  return sum(items.map((item) => multiply(item.price, item.quantity)));
}

/** A unique id per pushed event, for platform-side deduplication. */
function newEventId(): string {
  try {
    return window.crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }
}

/**
 * Report one event to every configured tracker. Money crosses to the platforms
 * in MAJOR units (they want 64.99, not 6499), converted through `@nexum/money`
 * only. Never throws: measurement must not break a purchase.
 */
export function trackEvent(event: ShopEvent): void {
  if (typeof window === "undefined") return;
  try {
    const major = (amount: Minor): number => Number(toDecimalString(amount, event.currency));
    const items = event.items.map((item) => ({
      item_id: item.id,
      item_name: item.name,
      ...(item.variant === null ? {} : { item_variant: item.variant }),
      ...(item.category === null ? {} : { item_category: item.category }),
      price: major(item.price),
      quantity: item.quantity,
    }));
    const ga4 = {
      currency: event.currency,
      value: major(event.value),
      items,
      ...(event.name === "add_shipping_info" ? { shipping_tier: event.shippingTier } : {}),
      ...(event.name === "purchase" ? { transaction_id: event.transactionId, shipping: major(event.shipping) } : {}),
    };

    window.gtag?.("event", event.name, ga4);

    // TikTok's own field names ride inside `ecommerce`, so Google's documented
    // reset (`ecommerce: null`) clears them too: GTM merges pushes, and a
    // stale content_ids would otherwise leak into the next event.
    const contentIds = event.items.map((item) => item.id);
    pushToDataLayer(
      {
        event: event.name,
        event_id: event.name === "purchase" ? event.transactionId : newEventId(),
        ecommerce: {
          ...ga4,
          content_type: "product",
          content_ids: contentIds,
          ...(contentIds.length === 1 ? { content_id: contentIds[0] } : {}),
          contents: items.map((item) => ({
            content_id: item.item_id,
            content_name: item.item_name,
            ...(item.item_category === undefined ? {} : { content_category: item.item_category }),
            price: item.price,
            quantity: item.quantity,
          })),
        },
      },
      true,
    );

    window.umami?.track(event.name, {
      value: major(event.value),
      currency: event.currency,
      ...(event.name === "purchase" ? { order: event.transactionId } : {}),
    });
  } catch {
    // A tracker's own failure is not the shopper's problem.
  }
}

/**
 * Hand one event to the Tag Manager container. `ecommerce: null` first is
 * Google's documented reset for ecommerce pushes.
 *
 * PUSHED WHATEVER THE BANNER SAID. Under Consent Mode the container's Google
 * tags read the consent state themselves and, when it is denied, send only a
 * cookieless ping — which is what lets Google model the conversions of
 * visitors who declined. Non-Google tags (the TikTok pixel) must be given
 * consent checks in the container; that is the container's job.
 */
function pushToDataLayer(payload: Record<string, unknown>, ecommerce = false): void {
  if (gtmContainerId() === null) return;
  window.dataLayer = window.dataLayer ?? [];
  if (ecommerce) window.dataLayer.push({ ecommerce: null });
  window.dataLayer.push(payload);
}

// ---------------------------------------------------------------------------
// Purchase hand-off across the payment provider's redirect.
// ---------------------------------------------------------------------------

const PENDING_PURCHASE_KEY = "nexum_pending_purchase_v2";
const REPORTED_PURCHASE_PREFIX = "nexum_purchase_reported_v1:";

const pendingItemSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().max(300),
  variant: z.string().max(300).nullable(),
  category: z.string().max(300).nullable(),
  price: nonNegativeMinorSchema,
  quantity: z.number().int().min(1).max(999),
});

const pendingPurchaseSchema = z.object({
  orderNumber: z.string().min(1),
  value: nonNegativeMinorSchema,
  shipping: nonNegativeMinorSchema,
  currency: currencyCodeSchema,
  items: z.array(pendingItemSchema).max(ITEM_MAX),
});

export type PendingPurchase = z.infer<typeof pendingPurchaseSchema>;

/**
 * Remember the order when the shopper leaves for the payment page. The public
 * status endpoint the confirmation page polls says only WHETHER the order is
 * paid — deliberately: it is keyed by order number alone, so it must not hand
 * out amounts or contents. The purchase event's details therefore come from
 * here, and its trigger (PAID) from the API.
 */
export function rememberPendingPurchase(purchase: PendingPurchase): void {
  try {
    window.sessionStorage.setItem(PENDING_PURCHASE_KEY, JSON.stringify(purchase));
  } catch {
    // Unpersisted: the purchase simply goes unreported client-side.
  }
}

/**
 * Report a confirmed purchase ONCE per order and browser — reloading the
 * confirmation page must not count the sale twice. The stored order is parsed,
 * not trusted: it came back out of browser storage.
 */
export function reportConfirmedPurchase(orderNumber: string): void {
  try {
    if (window.localStorage.getItem(REPORTED_PURCHASE_PREFIX + orderNumber) === "1") return;
    const raw = window.sessionStorage.getItem(PENDING_PURCHASE_KEY);
    if (raw === null) return;
    const pending = pendingPurchaseSchema.safeParse(JSON.parse(raw));
    if (!pending.success || pending.data.orderNumber !== orderNumber) return;
    const { value, shipping, currency, items } = pending.data;
    trackEvent({ name: "purchase", transactionId: orderNumber, value, shipping, currency, items });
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
  if (typeof window === "undefined" || !hasConsent("marketing")) return null;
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
