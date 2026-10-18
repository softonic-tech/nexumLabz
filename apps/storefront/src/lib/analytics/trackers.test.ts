import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toMinor } from "@nexum/money";

import {
  captureClickIds,
  collectAdAttribution,
  consentTrackersConfigured,
  metaPixelId,
  rememberPendingPurchase,
  reportConfirmedPurchase,
  tiktokPixelId,
  trackEvent,
  trackPageView,
  umamiScriptUrl,
  umamiWebsiteId,
} from "./trackers";

let fbq: ReturnType<typeof vi.fn>;
let ttq: { track: ReturnType<typeof vi.fn>; page: ReturnType<typeof vi.fn> };
let gtag: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fbq = vi.fn();
  gtag = vi.fn();
  ttq = { track: vi.fn(), page: vi.fn() };
  window.fbq = fbq;
  window.gtag = gtag;
  window.ttq = ttq;
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  delete window.fbq;
  delete window.gtag;
  delete window.ttq;
  delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
});

describe("tracker ids", () => {
  it("accept only each platform's documented shape — they are inlined into scripts", () => {
    expect(metaPixelId("1141781928804319")).toBe("1141781928804319");
    expect(metaPixelId("114178');alert(1)//")).toBeNull();
    expect(tiktokPixelId("DB8ASIRC77UC7FTGKS60")).toBe("DB8ASIRC77UC7FTGKS60");
    expect(tiktokPixelId("db8asirc77uc7ftgks60")).toBeNull();
    expect(umamiWebsiteId("4d5d0066-1606-4c32-bf7d-fa3b41e2b986")).toBe("4d5d0066-1606-4c32-bf7d-fa3b41e2b986");
    expect(umamiWebsiteId("not-a-uuid")).toBeNull();
    expect(umamiScriptUrl(undefined)).toBe("https://cloud.umami.is/script.js");
    expect(umamiScriptUrl("javascript:alert(1)")).toBe("https://cloud.umami.is/script.js");
  });

  it("asks for consent only when a cookie-setting tracker is configured", () => {
    expect(consentTrackersConfigured()).toBe(false);
    process.env.NEXT_PUBLIC_META_PIXEL_ID = "1141781928804319";
    expect(consentTrackersConfigured()).toBe(true);
  });
});

describe("trackEvent", () => {
  it("reports AddToCart to every loaded platform in major units", () => {
    trackEvent({ name: "add_to_cart", id: "BPC-10", itemName: "BPC-157 10 mg", value: toMinor(6499), currency: "EUR", quantity: 1 });

    expect(fbq).toHaveBeenCalledWith(
      "track",
      "AddToCart",
      expect.objectContaining({ value: 64.99, currency: "EUR", content_ids: ["BPC-10"] }),
      undefined,
    );
    expect(ttq.track).toHaveBeenCalledWith("AddToCart", expect.objectContaining({ value: 64.99, currency: "EUR" }));
    expect(gtag).toHaveBeenCalledWith("event", "add_to_cart", expect.objectContaining({ value: 64.99 }));
  });

  it("tags Purchase with the order number for later server-side deduplication", () => {
    trackEvent({ name: "purchase", orderNumber: "NX-2026-000123", value: toMinor(14797), currency: "EUR" });

    expect(fbq).toHaveBeenCalledWith("track", "Purchase", expect.objectContaining({ value: 147.97 }), { eventID: "NX-2026-000123" });
    expect(ttq.track).toHaveBeenCalledWith("CompletePayment", expect.objectContaining({ event_id: "NX-2026-000123" }));
  });

  it("is a no-op before consent, when no tracker is loaded", () => {
    delete window.fbq;
    delete window.ttq;
    delete window.gtag;

    expect(() =>
      trackEvent({ name: "begin_checkout", value: toMinor(100), currency: "EUR", quantity: 1 }),
    ).not.toThrow();
  });

  it("tells the pixels about client-side page views", () => {
    trackPageView();

    expect(fbq).toHaveBeenCalledWith("track", "PageView");
    expect(ttq.page).toHaveBeenCalled();
  });
});

describe("purchase hand-off", () => {
  it("reports the remembered total once the order is confirmed paid, and only once", () => {
    rememberPendingPurchase("NX-2026-000123", toMinor(14797), "EUR");

    reportConfirmedPurchase("NX-2026-000123");
    reportConfirmedPurchase("NX-2026-000123");

    expect(fbq.mock.calls.filter((call) => call[1] === "Purchase")).toHaveLength(1);
  });

  it("does not report a different order's total", () => {
    rememberPendingPurchase("NX-2026-000123", toMinor(14797), "EUR");

    reportConfirmedPurchase("NX-2026-000999");

    expect(fbq).not.toHaveBeenCalled();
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
