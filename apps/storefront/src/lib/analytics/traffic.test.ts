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

function clearStorage(): void {
  window.sessionStorage.clear();
  window.localStorage.clear();
}

beforeEach(() => {
  clearStorage();
});

afterEach(() => {
  clearStorage();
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

describe("captureTraffic and collectTrafficSignals", () => {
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

  it("keeps nothing beyond the session without cookie consent", () => {
    captureTraffic(`${SHOP}/?utm_source=tiktok`, "", 0);
    window.sessionStorage.clear(); // the tab was closed

    expect(collectTrafficSignals(DAY_MS)).toBeNull();
  });

  it("keeps the source for 30 days once the visitor accepts the banner, and drops it after", () => {
    writeConsent("granted");
    captureTraffic(`${SHOP}/?utm_source=tiktok`, "", 0);
    window.sessionStorage.clear();

    expect(collectTrafficSignals(29 * DAY_MS)?.utmSource).toBe("tiktok");
    expect(collectTrafficSignals(31 * DAY_MS)).toBeNull();
  });

  it("persists this session's source when consent is given after landing, and deletes it on rejection", () => {
    captureTraffic(`${SHOP}/?utm_source=facebook`, "", 0);
    writeConsent("granted");
    applyTrafficConsent(true, 0);
    window.sessionStorage.clear();
    expect(collectTrafficSignals(DAY_MS)?.utmSource).toBe("facebook");

    applyTrafficConsent(false);
    expect(collectTrafficSignals(DAY_MS)).toBeNull();
  });

  it("reports nothing as a visit for an internal page load", () => {
    expect(captureTraffic(`${SHOP}/cart`, `${SHOP}/products`, 0)).toBeNull();
  });
});
