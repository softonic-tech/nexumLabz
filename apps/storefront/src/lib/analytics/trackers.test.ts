import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toMinor } from "@nexum/money";

import {
  captureClickIds,
  collectAdAttribution,
  consentTrackersConfigured,
  gtmContainerId,
  rememberPendingPurchase,
  reportConfirmedPurchase,
  tiktokPixelId,
  trackEvent,
  trackPageView,
  umamiScriptUrl,
  umamiWebsiteId,
} from "./trackers";

let gtag: ReturnType<typeof vi.fn>;

beforeEach(() => {
  gtag = vi.fn();
  window.gtag = gtag;
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  delete window.gtag;
  delete window.dataLayer;
  delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  delete process.env.NEXT_PUBLIC_GTM_ID;
});

/** A TikTok pixel on the page, and a stray Meta one that must never be called. */
function pixelGlobals(): { fbq: ReturnType<typeof vi.fn>; ttqTrack: ReturnType<typeof vi.fn>; ttqPage: ReturnType<typeof vi.fn> } {
  const fbq = vi.fn();
  const ttqTrack = vi.fn();
  const ttqPage = vi.fn();
  Object.assign(window, { fbq, ttq: { track: ttqTrack, page: ttqPage, load: vi.fn() } });
  return { fbq, ttqTrack, ttqPage };
}

function removePixelGlobals(): void {
  Reflect.deleteProperty(window, "fbq");
  Reflect.deleteProperty(window, "ttq");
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
    expect(tiktokPixelId("DBP2DK3C77U4J2JR62UG")).toBe("DBP2DK3C77U4J2JR62UG");
    expect(tiktokPixelId("DBP2');alert(1)//")).toBeNull();
    expect(tiktokPixelId("dbp2dk3c77u4j2jr62ug")).toBeNull();
    expect(tiktokPixelId(undefined)).toBeNull();
  });

  it("asks for consent only when a cookie-setting tracker is configured", () => {
    expect(consentTrackersConfigured()).toBe(false);
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST1234";
    expect(consentTrackersConfigured()).toBe(true);
  });

  it("treats a Tag Manager container as a cookie-setting tracker", () => {
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
    expect(consentTrackersConfigured()).toBe(true);
  });

  it("treats a TikTok pixel as a cookie-setting tracker, and no longer a Meta pixel id", () => {
    process.env.NEXT_PUBLIC_META_PIXEL_ID = "1141781928804319";
    try {
      expect(consentTrackersConfigured()).toBe(false);
      process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID = "DBP2DK3C77U4J2JR62UG";
      expect(consentTrackersConfigured()).toBe(true);
    } finally {
      delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
      delete process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID;
    }
  });
});

describe("trackEvent", () => {
  it("reports AddToCart to GA4 in major units", () => {
    trackEvent({ name: "add_to_cart", id: "BPC-10", itemName: "BPC-157 10 mg", value: toMinor(6499), currency: "EUR", quantity: 1 });

    expect(gtag).toHaveBeenCalledWith(
      "event",
      "add_to_cart",
      expect.objectContaining({ value: 64.99, currency: "EUR", items: [{ item_id: "BPC-10", item_name: "BPC-157 10 mg", quantity: 1 }] }),
    );
  });

  it("tags Purchase with the order number as the transaction id", () => {
    trackEvent({ name: "purchase", orderNumber: "NX-2026-000123", value: toMinor(14797), currency: "EUR" });

    expect(gtag).toHaveBeenCalledWith(
      "event",
      "purchase",
      expect.objectContaining({ value: 147.97, transaction_id: "NX-2026-000123" }),
    );
  });

  it("never calls a Meta pixel, even if one is somehow on the page", () => {
    window.localStorage.setItem("nexum_analytics_consent_v1", "granted");
    const { fbq } = pixelGlobals();
    try {
      trackEvent({ name: "add_to_cart", id: "BPC-10", itemName: "BPC-157 10 mg", value: toMinor(6499), currency: "EUR", quantity: 1 });

      expect(fbq).not.toHaveBeenCalled();
    } finally {
      removePixelGlobals();
    }
  });

  it("reports AddToCart to TikTok in major units, with consent", () => {
    window.localStorage.setItem("nexum_analytics_consent_v1", "granted");
    const { ttqTrack } = pixelGlobals();
    try {
      trackEvent({ name: "add_to_cart", id: "BPC-10", itemName: "BPC-157 10 mg", value: toMinor(6499), currency: "EUR", quantity: 2 });

      expect(ttqTrack).toHaveBeenCalledWith("AddToCart", {
        value: 64.99,
        currency: "EUR",
        contents: [{ content_id: "BPC-10", content_name: "BPC-157 10 mg", quantity: 2 }],
        content_type: "product",
      });
    } finally {
      removePixelGlobals();
    }
  });

  it("reports a purchase to TikTok as CompletePayment, deduplicated by the order number", () => {
    window.localStorage.setItem("nexum_analytics_consent_v1", "granted");
    const { ttqTrack } = pixelGlobals();
    try {
      trackEvent({ name: "purchase", orderNumber: "NX-2026-000123", value: toMinor(14797), currency: "EUR" });

      expect(ttqTrack).toHaveBeenCalledWith("CompletePayment", {
        value: 147.97,
        currency: "EUR",
        event_id: "NX-2026-000123",
      });
    } finally {
      removePixelGlobals();
    }
  });

  it("sends TikTok nothing without consent — its stub would replay the queue on accept", () => {
    const { ttqTrack } = pixelGlobals();
    try {
      trackEvent({ name: "begin_checkout", value: toMinor(100), currency: "EUR", quantity: 1 });
      window.localStorage.setItem("nexum_analytics_consent_v1", "denied");
      trackEvent({ name: "begin_checkout", value: toMinor(100), currency: "EUR", quantity: 1 });

      expect(ttqTrack).not.toHaveBeenCalled();
    } finally {
      removePixelGlobals();
    }
  });

  it("is a no-op before consent, when no tracker is loaded", () => {
    delete window.gtag;

    expect(() =>
      trackEvent({ name: "begin_checkout", value: toMinor(100), currency: "EUR", quantity: 1 }),
    ).not.toThrow();
  });
});

describe("trackPageView", () => {
  it("tells TikTok about a client-side route change only with consent", () => {
    const { ttqPage } = pixelGlobals();
    try {
      trackPageView();
      expect(ttqPage).not.toHaveBeenCalled();

      window.localStorage.setItem("nexum_analytics_consent_v1", "granted");
      trackPageView();
      expect(ttqPage).toHaveBeenCalledTimes(1);
    } finally {
      removePixelGlobals();
    }
  });
});

describe("trackEvent — Tag Manager dataLayer", () => {
  it("pushes GA4-format ecommerce, resetting the previous ecommerce object first", () => {
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
    window.localStorage.setItem("nexum_analytics_consent_v1", "granted");

    trackEvent({ name: "purchase", orderNumber: "NX-2026-000123", value: toMinor(14797), currency: "EUR" });

    expect(window.dataLayer).toEqual([
      { ecommerce: null },
      { event: "purchase", ecommerce: { currency: "EUR", value: 147.97, transaction_id: "NX-2026-000123" } },
    ]);
  });

  it("includes the item for product events", () => {
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
    window.localStorage.setItem("nexum_analytics_consent_v1", "granted");

    trackEvent({ name: "view_item", id: "BPC-10", itemName: "BPC-157 10 mg", value: toMinor(6499), currency: "EUR", quantity: 1 });

    expect(window.dataLayer?.[1]).toEqual({
      event: "view_item",
      ecommerce: {
        currency: "EUR",
        value: 64.99,
        items: [{ item_id: "BPC-10", item_name: "BPC-157 10 mg", quantity: 1 }],
      },
    });
  });

  it("pushes before consent too — the container's tags read the consent state themselves", () => {
    // Consent Mode v2 advanced: a denied state turns Google's tags into
    // cookieless pings, which is what lets Google model declined visitors.
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
    trackEvent({ name: "begin_checkout", value: toMinor(100), currency: "EUR", quantity: 1 });
    expect(window.dataLayer?.[1]).toMatchObject({ event: "begin_checkout" });
  });

  it("pushes nothing without a container", () => {
    delete process.env.NEXT_PUBLIC_GTM_ID;
    window.localStorage.setItem("nexum_analytics_consent_v1", "granted");
    trackEvent({ name: "begin_checkout", value: toMinor(100), currency: "EUR", quantity: 1 });
    expect(window.dataLayer).toBeUndefined();
  });
});

describe("purchase hand-off", () => {
  it("reports the remembered total once the order is confirmed paid, and only once", () => {
    rememberPendingPurchase("NX-2026-000123", toMinor(14797), "EUR");

    reportConfirmedPurchase("NX-2026-000123");
    reportConfirmedPurchase("NX-2026-000123");

    expect(gtag.mock.calls.filter((call) => call[1] === "purchase")).toHaveLength(1);
  });

  it("does not report a different order's total", () => {
    rememberPendingPurchase("NX-2026-000123", toMinor(14797), "EUR");

    reportConfirmedPurchase("NX-2026-000999");

    expect(gtag).not.toHaveBeenCalled();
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

  it("sends the pixels' cookies and the captured click id once the visitor accepted", () => {
    window.localStorage.setItem("nexum_analytics_consent_v1", "granted");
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
