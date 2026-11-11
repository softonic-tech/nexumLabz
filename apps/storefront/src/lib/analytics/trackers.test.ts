import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toMinor } from "@nexum/money";
import { cartItemSchema } from "@nexum/contracts";

import {
  captureClickIds,
  cartLineItem,
  collectAdAttribution,
  consentTrackersConfigured,
  gtmContainerId,
  rememberPendingPurchase,
  reportConfirmedPurchase,
  trackAccountEvent,
  trackCartChange,
  trackEvent,
  umamiScriptUrl,
  umamiWebsiteId,
  type AnalyticsItem,
} from "./trackers";

let gtag: ReturnType<typeof vi.fn>;

const BPC: AnalyticsItem = {
  id: "BPC-10",
  name: "BPC-157",
  variant: "10 mg",
  category: "Recovery",
  price: toMinor(6499),
  quantity: 2,
};
const TB: AnalyticsItem = { id: "TB-5", name: "TB-500", variant: null, category: null, price: toMinor(3500), quantity: 1 };

beforeEach(() => {
  gtag = vi.fn();
  window.gtag = gtag;
  window.localStorage.clear();
  window.sessionStorage.clear();
  process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
});

afterEach(() => {
  delete window.gtag;
  delete window.dataLayer;
  delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  delete process.env.NEXT_PUBLIC_GTM_ID;
  Reflect.deleteProperty(window, "ttq");
});

/** The dataLayer's event pushes (not the `ecommerce: null` resets), in order. */
function eventPushes(): Record<string, unknown>[] {
  return (window.dataLayer ?? []).filter(
    (entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null && "event" in entry,
  );
}

describe("tracker ids", () => {
  it("accept only each platform's documented shape — they are inlined into scripts", () => {
    expect(gtmContainerId("GTM-KCDK35KC")).toBe("GTM-KCDK35KC");
    expect(gtmContainerId(" GTM-KCDK35KC ")).toBe("GTM-KCDK35KC");
    expect(gtmContainerId("GTM-1');alert(1)//")).toBeNull();
    expect(gtmContainerId("G-ABC123")).toBeNull();
    expect(umamiWebsiteId("4d5d0066-1606-4c32-bf7d-fa3b41e2b986")).toBe("4d5d0066-1606-4c32-bf7d-fa3b41e2b986");
    expect(umamiWebsiteId("not-a-uuid")).toBeNull();
    expect(umamiScriptUrl(undefined)).toBe("https://cloud.umami.is/script.js");
    expect(umamiScriptUrl("javascript:alert(1)")).toBe("https://cloud.umami.is/script.js");
  });

  it("asks for consent only when a cookie-setting tracker is configured", () => {
    delete process.env.NEXT_PUBLIC_GTM_ID;
    expect(consentTrackersConfigured()).toBe(false);
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST1234";
    expect(consentTrackersConfigured()).toBe(true);
  });

  it("treats a Tag Manager container as a cookie-setting tracker, and no longer a pixel id", () => {
    delete process.env.NEXT_PUBLIC_GTM_ID;
    process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID = "DBP2DK3C77U4J2JR62UG";
    try {
      expect(consentTrackersConfigured()).toBe(false);
      process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
      expect(consentTrackersConfigured()).toBe(true);
    } finally {
      delete process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID;
    }
  });
});

describe("trackEvent — the dataLayer", () => {
  it("pushes GA4 ecommerce with TikTok's fields inside it, after Google's reset", () => {
    trackEvent({ name: "add_to_cart", items: [BPC], value: toMinor(12998), currency: "EUR" });

    const layer = window.dataLayer ?? [];
    expect(layer[0]).toEqual({ ecommerce: null });
    expect(layer[1]).toMatchObject({
      event: "add_to_cart",
      ecommerce: {
        currency: "EUR",
        value: 129.98,
        items: [{ item_id: "BPC-10", item_name: "BPC-157", item_variant: "10 mg", item_category: "Recovery", price: 64.99, quantity: 2 }],
        content_type: "product",
        content_id: "BPC-10",
        content_ids: ["BPC-10"],
        contents: [{ content_id: "BPC-10", content_name: "BPC-157", content_category: "Recovery", price: 64.99, quantity: 2 }],
      },
    });
    expect(typeof (layer[1] as { event_id: unknown }).event_id).toBe("string");
  });

  it("omits fields a line does not have, and content_id when there are several items", () => {
    trackEvent({ name: "view_cart", items: [BPC, TB], value: toMinor(16498), currency: "EUR" });

    const [push] = eventPushes();
    const ecommerce = (push as { ecommerce: Record<string, unknown> }).ecommerce;
    expect(ecommerce["content_ids"]).toEqual(["BPC-10", "TB-5"]);
    expect(ecommerce).not.toHaveProperty("content_id");
    expect((ecommerce["items"] as Record<string, unknown>[])[1]).toEqual({ item_id: "TB-5", item_name: "TB-500", price: 35, quantity: 1 });
  });

  it("gives every event its own event_id, and a purchase the order number", () => {
    trackEvent({ name: "view_item", items: [BPC], value: toMinor(6499), currency: "EUR" });
    trackEvent({ name: "view_item", items: [BPC], value: toMinor(6499), currency: "EUR" });
    trackEvent({ name: "purchase", transactionId: "NX-1042", items: [BPC], value: toMinor(13497), shipping: toMinor(499), currency: "EUR" });

    const [first, second, purchase] = eventPushes();
    expect(first?.["event_id"]).not.toBe(second?.["event_id"]);
    expect(purchase).toMatchObject({
      event: "purchase",
      event_id: "NX-1042",
      ecommerce: { transaction_id: "NX-1042", value: 134.97, shipping: 4.99, currency: "EUR" },
    });
  });

  it("names the delivery method on add_shipping_info", () => {
    trackEvent({ name: "add_shipping_info", items: [BPC], value: toMinor(13497), currency: "EUR", shippingTier: "UPS Standard" });
    expect(eventPushes()[0]).toMatchObject({ event: "add_shipping_info", ecommerce: { shipping_tier: "UPS Standard" } });
  });

  it("pushes before consent too — the container's tags read the consent state themselves", () => {
    expect(window.localStorage.getItem("nexum_consent_v2")).toBeNull();
    trackEvent({ name: "begin_checkout", items: [BPC], value: toMinor(12998), currency: "EUR" });
    expect(eventPushes()).toHaveLength(1);
  });

  it("pushes nothing without a container", () => {
    delete process.env.NEXT_PUBLIC_GTM_ID;
    trackEvent({ name: "add_to_cart", items: [BPC], value: toMinor(12998), currency: "EUR" });
    expect(window.dataLayer).toBeUndefined();
  });

  it("sends the same GA4 payload to a direct GA4 tag when one is loaded", () => {
    trackEvent({ name: "purchase", transactionId: "NX-1042", items: [TB], value: toMinor(3500), shipping: toMinor(0), currency: "EUR" });
    expect(gtag).toHaveBeenCalledWith(
      "event",
      "purchase",
      expect.objectContaining({ transaction_id: "NX-1042", value: 35, currency: "EUR", shipping: 0 }),
    );
  });

  it("never calls a TikTok pixel itself — TikTok is the container's", () => {
    const track = vi.fn();
    Object.assign(window, { ttq: { track, page: vi.fn(), load: vi.fn() } });
    window.localStorage.setItem("nexum_analytics_consent_v1", "granted");

    trackEvent({ name: "add_to_cart", items: [BPC], value: toMinor(12998), currency: "EUR" });
    trackAccountEvent({ name: "login", method: "password" });

    expect(track).not.toHaveBeenCalled();
  });
});

describe("cartLineItem", () => {
  it("carries the cart line's category, so cart and checkout events name it like the product page", () => {
    const line = cartItemSchema.parse({
      id: "5d4c3b2a-1e0f-4a9b-8c7d-6e5f4a3b2c10",
      variantId: "8c2d1e0f-3a4b-4c5d-8e9f-0a1b2c3d4e5f",
      productId: "1d2c1e0f-3a4b-4c5d-8e9f-0a1b2c3d4e5f",
      productSlug: "bpc-157",
      name: "BPC-157",
      variantName: "10 mg",
      sku: "BPC-10",
      imageUrl: null,
      quantity: 2,
      unitPriceGross: 6499,
      lineTotalGross: 12998,
      priceChanged: false,
      category: "Recovery",
    });

    expect(cartLineItem(line)).toEqual({ ...BPC, category: "Recovery" });
  });
});

describe("trackCartChange", () => {
  it("values the moved lines, and reports nothing when nothing moved", () => {
    trackCartChange("remove_from_cart", [BPC, TB], "EUR");
    trackCartChange("remove_from_cart", [], "EUR");

    expect(eventPushes()).toHaveLength(1);
    expect(eventPushes()[0]).toMatchObject({ event: "remove_from_cart", ecommerce: { value: 164.98 } });
  });
});

describe("trackAccountEvent", () => {
  it("pushes sign_up and login with their method", () => {
    trackAccountEvent({ name: "sign_up", method: "email" });
    trackAccountEvent({ name: "login", method: "email_code" });

    const pushes = eventPushes();
    expect(pushes).toMatchObject([
      { event: "sign_up", method: "email" },
      { event: "login", method: "email_code" },
    ]);
    expect(pushes.every((push) => typeof push["event_id"] === "string")).toBe(true);
  });
});

describe("purchase hand-off", () => {
  const pending = {
    orderNumber: "NX-1042",
    value: toMinor(13497),
    shipping: toMinor(499),
    currency: "EUR" as const,
    items: [BPC],
  };

  it("reports the remembered order — lines and total — once confirmed paid, and only once", () => {
    rememberPendingPurchase(pending);

    reportConfirmedPurchase("NX-1042");
    reportConfirmedPurchase("NX-1042");

    const purchases = eventPushes().filter((push) => push["event"] === "purchase");
    expect(purchases).toHaveLength(1);
    expect(purchases[0]).toMatchObject({
      event_id: "NX-1042",
      ecommerce: { transaction_id: "NX-1042", value: 134.97, shipping: 4.99, content_ids: ["BPC-10"] },
    });
  });

  it("does not report a different order's lines", () => {
    rememberPendingPurchase(pending);
    reportConfirmedPurchase("NX-9999");
    expect(eventPushes()).toHaveLength(0);
  });

  it("refuses a tampered stored order rather than reporting it", () => {
    window.sessionStorage.setItem("nexum_pending_purchase_v2", JSON.stringify({ ...pending, value: -5 }));
    reportConfirmedPurchase("NX-1042");
    expect(eventPushes()).toHaveLength(0);
  });
});

describe("collectAdAttribution", () => {
  afterEach(() => {
    document.cookie = "_fbp=; max-age=0";
    document.cookie = "_ttp=; max-age=0";
  });

  it("sends nothing without marketing consent", () => {
    document.cookie = "_fbp=fb.1.123.456";

    expect(collectAdAttribution()).toBeNull();
  });

  it("sends nothing with analytics consent alone — the ids are for advertising", () => {
    window.localStorage.setItem("nexum_consent_v2", JSON.stringify({ analytics: true, marketing: false }));
    document.cookie = "_ttp=ttp-abc";

    expect(collectAdAttribution()).toBeNull();
  });

  it("sends the pixels' cookies and the captured click id once the visitor accepted marketing", () => {
    window.localStorage.setItem("nexum_consent_v2", JSON.stringify({ analytics: false, marketing: true }));
    document.cookie = "_fbp=fb.1.123.456";
    document.cookie = "_ttp=ttp-abc";
    captureClickIds("?ttclid=click-1&utm_source=tiktok");

    expect(collectAdAttribution()).toEqual({
      fbp: "fb.1.123.456",
      fbc: null,
      ttp: "ttp-abc",
      ttclid: "click-1",
      sourceUrl: `${window.location.origin}${window.location.pathname}`,
    });
  });
});
