import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { measurementId } from "@/lib/analytics/consent";

// next/script injects into <head> at runtime; here it only has to say WHAT it
// would load, so each script renders as a marker carrying its src or id.
vi.mock("next/script", () => ({
  default: ({ id, src }: { id?: string; src?: string }) => (
    <span data-testid="script" data-id={id} data-src={src} />
  ),
}));

// The landing counter (NX-20) posts to the API on mount; this suite is about
// consent and tags, so the network call is a recorded no-op here.
const { recordVisit } = vi.hoisted(() => ({
  recordVisit: vi.fn(async () => ({ source: "DIRECT" as const })),
}));
vi.mock("@/lib/api", () => ({ recordVisit }));

const { Analytics } = await import("./analytics");

const GA4_SRC = "https://www.googletagmanager.com/gtag/js?id=G-TEST1234";

function scriptIds(): (string | undefined)[] {
  return screen.queryAllByTestId("script").map((node) => node.dataset["id"] ?? node.dataset["src"]);
}

beforeEach(() => {
  window.localStorage.clear();
  process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST1234";
});

afterEach(() => {
  delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
  delete process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID;
  delete process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID;
  delete process.env.NEXT_PUBLIC_GTM_ID;
  window.localStorage.clear();
});

describe("measurementId", () => {
  it("accepts only the documented G-XXXX shape, since it is inlined into a script", () => {
    expect(measurementId("G-ABC123")).toBe("G-ABC123");
    expect(measurementId(" G-ABC123 ")).toBe("G-ABC123");
    for (const raw of ["", "UA-123-1", "G-abc", "G-ABC');alert(1);//"]) {
      expect(measurementId(raw)).toBeNull();
    }
  });

  it("reads NEXT_PUBLIC_GA_MEASUREMENT_ID by default, and is null when it is unset", () => {
    expect(measurementId()).toBe("G-TEST1234");
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    expect(measurementId()).toBeNull();
  });
});

describe("<Analytics /> — no cookie banner, consent granted by default", () => {
  it("shows no banner and loads the direct GA4 tag without asking", async () => {
    render(<Analytics />);

    await screen.findAllByTestId("script");
    expect(scriptIds()).toContain(GA4_SRC);
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  it("still honours a reject stored before the banner was removed", () => {
    window.localStorage.setItem("nexum_consent_v2", JSON.stringify({ analytics: false, marketing: false }));
    render(<Analytics />);

    expect(scriptIds()).not.toContain(GA4_SRC);
  });

  it("still honours the pre-split single 'denied' answer", () => {
    window.localStorage.setItem("nexum_analytics_consent_v1", "denied");
    render(<Analytics />);

    expect(scriptIds()).not.toContain(GA4_SRC);
  });

  it("never loads the Tag Manager container itself — the layout's head script does", () => {
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
    render(<Analytics />);

    expect(scriptIds()).toEqual([]);
  });
});

describe("<Analytics /> — no ad pixel in code, cookieless Umami", () => {
  it("loads no TikTok or Meta pixel, even with their old ids still set", () => {
    process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID = "DBP2DK3C77U4J2JR62UG";
    process.env.NEXT_PUBLIC_META_PIXEL_ID = "1141781928804319";
    const load = vi.fn();
    Object.assign(window, { ttq: { load, page: vi.fn(), track: vi.fn() } });
    render(<Analytics />);

    expect(load).not.toHaveBeenCalled();
    expect(scriptIds()).not.toContain("meta-pixel");
    Reflect.deleteProperty(window, "ttq");
  });

  it("loads cookieless Umami for everyone", () => {
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID = "4d5d0066-1606-4c32-bf7d-fa3b41e2b986";
    render(<Analytics />);

    expect(scriptIds()).toEqual(["https://cloud.umami.is/script.js"]);
  });
});
