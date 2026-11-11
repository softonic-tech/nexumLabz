import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { writeConsent } from "./consent";
import {
  applyTrafficConsent,
  captureTraffic,
  collectTrafficSignals,
  readLandingSignals,
} from "./traffic";

const SHOP = "https://nexumlabs.eu";
const DAY_MS = 24 * 60 * 60 * 1000;

function reset(): void {
  // Rejecting clears the module's in-memory landing as well as both stores.
  applyTrafficConsent(false);
  window.sessionStorage.clear();
  window.localStorage.clear();
}

beforeEach(() => {
  reset();
});

afterEach(() => {
  reset();
});

describe("readLandingSignals", () => {
  it("reads the UTM tags, the click-id KIND, the referring host and the bare path", () => {
    expect(
      readLandingSignals(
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
    expect(readLandingSignals(`${SHOP}/es`, `${SHOP}/products`)).toBeNull();
    expect(readLandingSignals(`${SHOP}/es`, "https://www.nexumlabs.eu/products")).toBeNull();
  });

  it("is not a landing when the visitor comes back from the dashboard or the payment page", () => {
    // "Back to the shop" from the account area must not turn a TikTok customer into a referral.
    expect(readLandingSignals(`${SHOP}/`, "https://app.nexumlabs.eu/")).toBeNull();
    expect(readLandingSignals(`${SHOP}/checkout/processing`, "https://whop.com/")).toBeNull();
  });

  it("is a DIRECT landing — no signal at all — for a typed URL or a bookmark", () => {
    expect(readLandingSignals(`${SHOP}/`, "")).toEqual({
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
    expect(captureTraffic(`${SHOP}/?utm_source=tiktok`, "", 0)?.utmSource).toBe("tiktok");
  });

  it("reports nothing for an internal page load", () => {
    expect(captureTraffic(`${SHOP}/cart`, `${SHOP}/products`, 0)).toBeNull();
  });
});

describe("attribution without cookie consent", () => {
  it("stores nothing on the device and attaches nothing to the order", () => {
    captureTraffic(`${SHOP}/?utm_source=tiktok`, "", 0);

    expect(window.sessionStorage.length).toBe(0);
    expect(window.localStorage.length).toBe(0);
    expect(collectTrafficSignals(0)).toBeNull();
  });
});

describe("attribution with cookie consent", () => {
  beforeEach(() => {
    writeConsent({ analytics: true, marketing: false });
  });

  it("labels this session's checkout with its landing", () => {
    captureTraffic(`${SHOP}/?utm_source=instagram`, "", 0);
    expect(collectTrafficSignals(0)?.utmSource).toBe("instagram");
  });

  it("does not let a later DIRECT landing overwrite a remembered source", () => {
    captureTraffic(`${SHOP}/`, "https://l.instagram.com/", 0);
    captureTraffic(`${SHOP}/`, "", 0);
    expect(collectTrafficSignals(0)?.referrerHost).toBe("l.instagram.com");
  });

  it("lets a later landing WITH a signal replace the remembered one", () => {
    captureTraffic(`${SHOP}/`, "https://l.instagram.com/", 0);
    captureTraffic(`${SHOP}/?utm_source=tiktok`, "", 0);
    expect(collectTrafficSignals(0)?.utmSource).toBe("tiktok");
  });

  it("keeps the source for 30 days, and drops it after", () => {
    captureTraffic(`${SHOP}/?utm_source=tiktok`, "", 0);
    window.sessionStorage.clear();
    applyTrafficConsentKeepingConsent();

    expect(collectTrafficSignals(29 * DAY_MS)?.utmSource).toBe("tiktok");
    expect(collectTrafficSignals(31 * DAY_MS)).toBeNull();
  });
});

describe("answering the banner after landing", () => {
  it("keeps the landing once the visitor accepts, and forgets every copy when they reject", () => {
    captureTraffic(`${SHOP}/?utm_source=facebook`, "", 0);
    expect(window.localStorage.length).toBe(0);

    writeConsent({ analytics: true, marketing: false });
    applyTrafficConsent(true, 0);
    expect(collectTrafficSignals(DAY_MS)?.utmSource).toBe("facebook");

    applyTrafficConsent(false);
    expect(collectTrafficSignals(DAY_MS)).toBeNull();
  });
});

/**
 * A new page load in the same browser: the module's memory is gone, only what
 * the device kept remains. Simulated by forgetting the in-memory landing
 * without touching the stores (rejecting would wipe them too).
 */
function applyTrafficConsentKeepingConsent(): void {
  const kept = window.localStorage.getItem("nexum_traffic_v1");
  const consent = window.localStorage.getItem("nexum_consent_v2");
  applyTrafficConsent(false);
  if (kept !== null) window.localStorage.setItem("nexum_traffic_v1", kept);
  if (consent !== null) window.localStorage.setItem("nexum_consent_v2", consent);
}
