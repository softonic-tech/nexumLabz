import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Traffic = typeof import("./traffic");
let t: Traffic;

const SHOP = "https://nexumlabs.eu";
const DAY_MS = 24 * 60 * 60 * 1000;

/** A new page load in the same browser: the module's memory is gone, only what the device kept remains. */
async function newPageLoad(): Promise<void> {
  vi.resetModules();
  t = await import("./traffic");
}

beforeEach(async () => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  await newPageLoad();
});

afterEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe("readLandingSignals", () => {
  it("reads the UTM tags, the click-id KIND, the referring host and the bare path", () => {
    expect(
      t.readLandingSignals(
        `${SHOP}/products/bpc-157?utm_source=TikTok&utm_medium=social&utm_campaign=launch&ttclid=E.C.P.abc&email=a@b.c`,
        "https://www.tiktok.com/@nexumlabs",
      ),
    ).toEqual({
      utmSource: "tiktok",
      utmMedium: "social",
      utmCampaign: "launch",
      referrerHost: "www.tiktok.com",
      // The path only: the query string — which here even carries an email — never leaves.
      landingPath: "/products/bpc-157",
      clickId: "ttclid",
    });
  });

  it("is not a landing when the referrer is our own site, with or without www", () => {
    expect(t.readLandingSignals(`${SHOP}/es`, `${SHOP}/products`)).toBeNull();
    expect(t.readLandingSignals(`${SHOP}/es`, "https://www.nexumlabs.eu/products")).toBeNull();
  });

  it("is not a landing when the visitor comes back from the dashboard or the payment page", () => {
    // "Back to the shop" from the account area must not turn a TikTok customer into a referral.
    expect(t.readLandingSignals(`${SHOP}/`, "https://app.nexumlabs.eu/")).toBeNull();
    expect(t.readLandingSignals(`${SHOP}/checkout/processing`, "https://whop.com/")).toBeNull();
  });

  it("is a DIRECT landing — no signal at all — for a typed URL or a bookmark", () => {
    expect(t.readLandingSignals(`${SHOP}/`, "")).toEqual({
      utmSource: null,
      utmMedium: null,
      utmCampaign: null,
      referrerHost: null,
      landingPath: "/",
      clickId: null,
    });
  });
});

describe("captureTraffic — the visit count", () => {
  it("reports every new landing as a visit, consent or not", () => {
    expect(t.captureTraffic(`${SHOP}/?utm_source=tiktok`, "", 0)?.utmSource).toBe("tiktok");
  });

  it("reports nothing for an internal page load", () => {
    expect(t.captureTraffic(`${SHOP}/cart`, `${SHOP}/products`, 0)).toBeNull();
  });
});

describe("attribution after an earlier stored reject", () => {
  it("stores nothing on the device and attaches nothing to the order", () => {
    window.localStorage.setItem("nexum_analytics_consent_v1", "denied");
    t.captureTraffic(`${SHOP}/?utm_source=tiktok`, "", 0);

    expect(window.sessionStorage.length).toBe(0);
    expect(window.localStorage.length).toBe(1); // only the stored reject itself
    expect(t.collectTrafficSignals(0)).toBeNull();
  });
});

describe("attribution under the default consent — there is no banner", () => {
  it("labels this session's checkout with its landing", () => {
    t.captureTraffic(`${SHOP}/?utm_source=instagram`, "", 0);
    expect(t.collectTrafficSignals(0)?.utmSource).toBe("instagram");
  });

  it("does not let a later DIRECT landing overwrite a remembered source", () => {
    t.captureTraffic(`${SHOP}/`, "https://l.instagram.com/", 0);
    t.captureTraffic(`${SHOP}/`, "", 0);
    expect(t.collectTrafficSignals(0)?.referrerHost).toBe("l.instagram.com");
  });

  it("lets a later landing WITH a signal replace the remembered one", () => {
    t.captureTraffic(`${SHOP}/`, "https://l.instagram.com/", 0);
    t.captureTraffic(`${SHOP}/?utm_source=tiktok`, "", 0);
    expect(t.collectTrafficSignals(0)?.utmSource).toBe("tiktok");
  });

  it("keeps the source for 30 days, and drops it after", async () => {
    t.captureTraffic(`${SHOP}/?utm_source=tiktok`, "", 0);
    window.sessionStorage.clear();
    await newPageLoad();

    expect(t.collectTrafficSignals(29 * DAY_MS)?.utmSource).toBe("tiktok");
    expect(t.collectTrafficSignals(31 * DAY_MS)).toBeNull();
  });
});
