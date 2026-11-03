import { describe, expect, it } from "vitest";

import { createCheckoutSessionSchema } from "./commerce";
import {
  TRAFFIC_SOURCES,
  classifyTrafficSource,
  recordVisitSchema,
  toTrafficAttribution,
  trafficSignalsSchema,
  trafficSourceReportSchema,
  type TrafficSignals,
} from "./traffic";

function signals(partial: Partial<TrafficSignals>): TrafficSignals {
  return trafficSignalsSchema.parse(partial);
}

describe("classifyTrafficSource — UTM tags win", () => {
  it.each([
    [{ utmSource: "tiktok" }, "TIKTOK"],
    [{ utmSource: "instagram", utmMedium: "social" }, "INSTAGRAM"],
    [{ utmSource: "ig" }, "INSTAGRAM"],
    [{ utmSource: "facebook", utmMedium: "paid" }, "FACEBOOK"],
    [{ utmSource: "telegram" }, "TELEGRAM"],
    [{ utmSource: "google", utmMedium: "cpc" }, "PAID_SEARCH"],
    [{ utmSource: "google", utmMedium: "organic" }, "ORGANIC_SEARCH"],
    [{ utmSource: "newsletter" }, "EMAIL"],
    [{ utmSource: "partner-blog", utmMedium: "email" }, "EMAIL"],
    [{ utmSource: "linktree" }, "REFERRAL"],
  ] as const)("%o → %s", (partial, expected) => {
    expect(classifyTrafficSource(signals(partial))).toBe(expected);
  });

  it("trusts the tag over a contradicting referrer — in-app browsers lie about where they are", () => {
    expect(
      classifyTrafficSource(signals({ utmSource: "instagram", referrerHost: "l.facebook.com" })),
    ).toBe("INSTAGRAM");
  });

  it("normalises case and whitespace before comparing", () => {
    expect(classifyTrafficSource(signals({ utmSource: "  TikTok " }))).toBe("TIKTOK");
  });
});

describe("classifyTrafficSource — AI assistants", () => {
  it.each([
    [{ utmSource: "chatgpt.com" }, "AI_ASSISTANT"],
    [{ utmSource: "chatgpt" }, "AI_ASSISTANT"],
    [{ utmSource: "openai" }, "AI_ASSISTANT"],
    [{ utmSource: "perplexity" }, "AI_ASSISTANT"],
    [{ utmSource: "claude.ai" }, "AI_ASSISTANT"],
    [{ utmSource: "gemini" }, "AI_ASSISTANT"],
    [{ utmSource: "copilot.com" }, "AI_ASSISTANT"],
    [{ utmSource: "deepseek" }, "AI_ASSISTANT"],
  ] as const)("reads the tag %o as %s", (partial, expected) => {
    expect(classifyTrafficSource(signals(partial))).toBe(expected);
  });

  it.each([
    ["chatgpt.com", "AI_ASSISTANT"],
    ["www.chatgpt.com", "AI_ASSISTANT"],
    ["chat.openai.com", "AI_ASSISTANT"],
    ["www.perplexity.ai", "AI_ASSISTANT"],
    ["claude.ai", "AI_ASSISTANT"],
    ["gemini.google.com", "AI_ASSISTANT"],
    ["copilot.microsoft.com", "AI_ASSISTANT"],
    ["chat.deepseek.com", "AI_ASSISTANT"],
    ["com.openai.chatgpt", "AI_ASSISTANT"],
    ["com.anthropic.claude", "AI_ASSISTANT"],
    ["com.google.android.apps.bard", "AI_ASSISTANT"],
  ] as const)("reads the referrer %s as %s", (referrerHost, expected) => {
    expect(classifyTrafficSource(signals({ referrerHost }))).toBe(expected);
  });

  it("puts Gemini under AI, not Google search — by tag, by host, even with a Google Ads id", () => {
    // `gemini.google.com` contains "google", a search tag: the AI check must run first.
    expect(classifyTrafficSource(signals({ utmSource: "gemini.google.com" }))).toBe("AI_ASSISTANT");
    expect(
      classifyTrafficSource(signals({ utmSource: "gemini.google.com", utmMedium: "cpc" })),
    ).toBe("AI_ASSISTANT");
    expect(
      classifyTrafficSource(signals({ referrerHost: "gemini.google.com", clickId: "gclid" })),
    ).toBe("AI_ASSISTANT");
    // …while Google's own search front page is still search.
    expect(classifyTrafficSource(signals({ referrerHost: "www.google.com" }))).toBe("ORGANIC_SEARCH");
    expect(classifyTrafficSource(signals({ utmSource: "google" }))).toBe("ORGANIC_SEARCH");
  });

  it("trusts ChatGPT's own tag over an unrelated referrer", () => {
    expect(
      classifyTrafficSource(signals({ utmSource: "chatgpt.com", referrerHost: "www.google.com" })),
    ).toBe("AI_ASSISTANT");
  });

  it("does not mistake the rest of OpenAI, or a look-alike, for an assistant", () => {
    expect(classifyTrafficSource(signals({ referrerHost: "platform.openai.com" }))).toBe("REFERRAL");
    expect(classifyTrafficSource(signals({ referrerHost: "notchatgpt.com" }))).toBe("REFERRAL");
  });
});

describe("classifyTrafficSource — the referring host", () => {
  it.each([
    ["www.tiktok.com", "TIKTOK"],
    ["l.instagram.com", "INSTAGRAM"],
    ["m.facebook.com", "FACEBOOK"],
    ["l.facebook.com", "FACEBOOK"],
    ["t.me", "TELEGRAM"],
    ["web.telegram.org", "TELEGRAM"],
    ["www.google.es", "ORGANIC_SEARCH"],
    ["www.google.co.uk", "ORGANIC_SEARCH"],
    ["www.bing.com", "ORGANIC_SEARCH"],
    ["duckduckgo.com", "ORGANIC_SEARCH"],
    ["search.yahoo.com", "ORGANIC_SEARCH"],
    ["mail.google.com", "EMAIL"],
    ["outlook.live.com", "EMAIL"],
    ["www.reddit.com", "REFERRAL"],
  ] as const)("%s → %s", (referrerHost, expected) => {
    expect(classifyTrafficSource(signals({ referrerHost }))).toBe(expected);
  });

  it("counts only the search FRONT PAGES of Google and Yahoo as search", () => {
    expect(classifyTrafficSource(signals({ referrerHost: "docs.google.com" }))).toBe("REFERRAL");
    expect(classifyTrafficSource(signals({ referrerHost: "accounts.google.com" }))).toBe("REFERRAL");
    expect(classifyTrafficSource(signals({ referrerHost: "google.com.br" }))).toBe("ORGANIC_SEARCH");
    expect(classifyTrafficSource(signals({ referrerHost: "es.search.yahoo.com" }))).toBe("ORGANIC_SEARCH");
  });

  it.each([
    ["com.google.android.gm", "EMAIL"],
    ["com.google.android.googlequicksearchbox", "ORGANIC_SEARCH"],
    ["com.instagram.android", "INSTAGRAM"],
    ["com.zhiliaoapp.musically", "TIKTOK"],
    ["com.facebook.katana", "FACEBOOK"],
    ["org.telegram.messenger", "TELEGRAM"],
  ] as const)("reads the Android app %s as %s", (referrerHost, expected) => {
    expect(classifyTrafficSource(signals({ referrerHost }))).toBe(expected);
  });

  it("does not mistake a look-alike domain for the platform", () => {
    expect(classifyTrafficSource(signals({ referrerHost: "nottiktok.com" }))).toBe("REFERRAL");
    expect(classifyTrafficSource(signals({ referrerHost: "googleusercontent.com" }))).toBe("REFERRAL");
  });

  it("counts a search click that carried a Google Ads id as paid", () => {
    expect(
      classifyTrafficSource(signals({ referrerHost: "www.google.com", clickId: "gclid" })),
    ).toBe("PAID_SEARCH");
  });
});

describe("classifyTrafficSource — click ids and the fallbacks", () => {
  it("reads a click id when the referrer was stripped", () => {
    expect(classifyTrafficSource(signals({ clickId: "ttclid" }))).toBe("TIKTOK");
    expect(classifyTrafficSource(signals({ clickId: "fbclid" }))).toBe("FACEBOOK");
    expect(classifyTrafficSource(signals({ clickId: "gclid" }))).toBe("PAID_SEARCH");
  });

  it("is DIRECT with nothing at all, and REFERRAL for an unknown site", () => {
    expect(classifyTrafficSource(signals({}))).toBe("DIRECT");
    expect(classifyTrafficSource(signals({ referrerHost: "example.org" }))).toBe("REFERRAL");
  });
});

describe("trafficSignalsSchema", () => {
  it("defaults every field to null, so a caller sends only what it has", () => {
    expect(trafficSignalsSchema.parse({})).toEqual({
      utmSource: null,
      utmMedium: null,
      utmCampaign: null,
      referrerHost: null,
      landingPath: null,
      clickId: null,
    });
  });

  it("refuses a URL where a host belongs, and a path carrying a query string", () => {
    expect(trafficSignalsSchema.safeParse({ referrerHost: "https://instagram.com/x" }).success).toBe(false);
    expect(trafficSignalsSchema.safeParse({ landingPath: "/products?email=a@b.c" }).success).toBe(false);
    expect(trafficSignalsSchema.safeParse({ landingPath: "/products/bpc-157" }).success).toBe(true);
  });

  it("is strict: an unknown key — say, the click id itself — is refused", () => {
    expect(recordVisitSchema.safeParse({ fbclid: "IwAR0abc" }).success).toBe(false);
  });

  it("is optional on checkout, defaulting to null for a client that predates it", () => {
    const field = createCheckoutSessionSchema.shape.traffic;
    expect(field.parse(undefined)).toBeNull();
    expect(field.parse({ utmSource: "TikTok" })?.utmSource).toBe("tiktok");
  });
});

describe("toTrafficAttribution", () => {
  it("stores the classified source beside the raw tags, and never the click id", () => {
    const attribution = toTrafficAttribution(
      signals({ utmSource: "tiktok", utmCampaign: "launch", landingPath: "/", clickId: "ttclid" }),
    );
    expect(attribution).toEqual({
      trafficSource: "TIKTOK",
      utmSource: "tiktok",
      utmMedium: null,
      utmCampaign: "launch",
      referrerHost: null,
      landingPath: "/",
    });
  });
});

describe("trafficSourceReportSchema", () => {
  it("accepts a report with one row per source", () => {
    const report = {
      from: "2026-11-01T00:00:00.000Z",
      to: "2026-11-08T00:00:00.000Z",
      currency: "EUR",
      sources: TRAFFIC_SOURCES.map((source) => ({ source, visits: 0, checkouts: 0, orders: 0, revenue: 0 })),
      daily: [{ day: "2026-11-01", source: "TIKTOK", visits: 3, orders: 1, revenue: 4999 }],
      unattributed: { checkouts: 0, orders: 0, revenue: 0 },
    };
    expect(trafficSourceReportSchema.safeParse(report).success).toBe(true);
  });
});
