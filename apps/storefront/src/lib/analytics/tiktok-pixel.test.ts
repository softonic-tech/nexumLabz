import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { loadTikTokPixel, tiktokHeadScript, tiktokPixelLoaded } from "./tiktok-pixel";

const PIXEL_ID = "DBP2DK3C77U4J2JR62UG";

/** Run the head script exactly as the browser would: as source text, after a script tag of its own. */
function runHeadScript(pixelId = PIXEL_ID): void {
  // In the page the head script IS a <script>, which the stub's loader inserts before.
  document.head.appendChild(document.createElement("script"));
  Reflect.apply(new Function(tiktokHeadScript(pixelId)), undefined, []);
}

/** What the stub has queued, method names first. */
function queuedCalls(): unknown[] {
  const ttq: unknown = window.ttq;
  if (!Array.isArray(ttq)) return [];
  return ttq.map((entry: unknown): unknown => (Array.isArray(entry) ? (entry as unknown[])[0] : entry));
}

function pixelScriptSrc(): string | undefined {
  return document.querySelector<HTMLScriptElement>('script[src*="analytics.tiktok.com"]')?.src;
}

function reset(): void {
  Reflect.deleteProperty(window, "ttq");
  Reflect.deleteProperty(window, "TiktokAnalyticsObject");
  window.localStorage.clear();
  document.head.innerHTML = "";
}

beforeEach(reset);
afterEach(reset);

describe("tiktokHeadScript", () => {
  it("defines TikTok's stub on every page, but requests nothing before consent", () => {
    runHeadScript();

    expect(window.ttq).toBeDefined();
    expect(pixelScriptSrc()).toBeUndefined();
    expect(queuedCalls()).toEqual([]);
  });

  it("keeps a visitor who rejected unloaded", () => {
    window.localStorage.setItem("nexum_analytics_consent_v1", "denied");

    runHeadScript();

    expect(pixelScriptSrc()).toBeUndefined();
  });

  it("loads the pixel and records the page for a returning visitor who accepted", () => {
    window.localStorage.setItem("nexum_analytics_consent_v1", "granted");

    runHeadScript();

    expect(pixelScriptSrc()).toBe(`https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${PIXEL_ID}&lib=ttq`);
    expect(queuedCalls()).toEqual(["page"]);
  });

  it("JSON-encodes the id rather than splicing it into the source", () => {
    expect(tiktokHeadScript(PIXEL_ID)).toContain(`ttq.load("${PIXEL_ID}")`);
  });
});

describe("loadTikTokPixel", () => {
  it("loads the pixel and records the page when a new visitor accepts", () => {
    runHeadScript();

    loadTikTokPixel(PIXEL_ID);

    expect(tiktokPixelLoaded()).toBe(true);
    expect(queuedCalls()).toEqual(["page"]);
  });

  it("does not load it twice when the visitor accepts again on the same page", () => {
    window.localStorage.setItem("nexum_analytics_consent_v1", "granted");
    runHeadScript();

    loadTikTokPixel(PIXEL_ID);

    expect(document.querySelectorAll('script[src*="analytics.tiktok.com"]')).toHaveLength(1);
    expect(queuedCalls()).toEqual(["page"]);
  });

  it("is a no-op without the head script's stub", () => {
    expect(() => loadTikTokPixel(PIXEL_ID)).not.toThrow();
    expect(tiktokPixelLoaded()).toBe(false);
  });
});
