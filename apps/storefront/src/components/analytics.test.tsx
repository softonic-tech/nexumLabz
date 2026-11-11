import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import esMessages from "../../messages/es.json";
import { CONSENT_RESET_EVENT, measurementId } from "@/lib/analytics/consent";

// next/script injects into <head> at runtime; here it only has to say WHAT it
// would load, so each script renders as a marker carrying its src or id.
vi.mock("next/script", () => ({
  default: ({ id, src }: { id?: string; src?: string }) => (
    <span data-testid="script" data-id={id} data-src={src} />
  ),
}));

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
  Link: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

// The landing counter (NX-20) posts to the API on mount; this suite is about
// consent and tags, so the network call is a recorded no-op here.
const { recordVisit } = vi.hoisted(() => ({
  recordVisit: vi.fn(async () => ({ source: "DIRECT" as const })),
}));
vi.mock("@/lib/api", () => ({ recordVisit }));

const { Analytics } = await import("./analytics");

function renderAnalytics() {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <Analytics />
    </NextIntlClientProvider>,
  );
}

function storedConsent(): unknown {
  const raw = window.localStorage.getItem("nexum_consent_v2");
  return raw === null ? null : (JSON.parse(raw) as unknown);
}

function scriptSources(): (string | undefined)[] {
  return screen.queryAllByTestId("script").map((node) => node.dataset["src"]);
}

beforeEach(() => {
  window.localStorage.clear();
  // Most cases are about the banner itself, after the age gate was answered.
  window.localStorage.setItem("nexum_age_gate_ok_v3", "1");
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

describe("<Analytics /> — waits for the age gate", () => {
  it("shows no banner while the age gate is unanswered, then appears once it is accepted", async () => {
    window.localStorage.removeItem("nexum_age_gate_ok_v3");
    renderAnalytics();

    // The gate makes the page inert; a banner over it would cover the gate's
    // button and its own buttons would not respond — the reported bug.
    expect(screen.queryByRole("region", { name: "Cookies" })).not.toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event("nexum:age-accepted"));
    });

    expect(await screen.findByRole("region", { name: "Cookies" })).toBeInTheDocument();
  });
});

describe("<Analytics />", () => {
  it("loads nothing from Google and asks first", async () => {
    renderAnalytics();

    expect(await screen.findByRole("region", { name: "Cookies" })).toBeInTheDocument();
    expect(screen.queryAllByTestId("script")).toHaveLength(0);
  });

  it("loads gtag.js for the configured id only after the visitor accepts, and remembers it", async () => {
    renderAnalytics();
    await userEvent.click(await screen.findByRole("button", { name: "Aceptar todo" }));

    expect(scriptSources()).toContain("https://www.googletagmanager.com/gtag/js?id=G-TEST1234");
    expect(screen.queryByRole("region", { name: "Cookies" })).not.toBeInTheDocument();
    expect(storedConsent()).toEqual({ analytics: true, marketing: true });
  });

  it("loads nothing when the visitor rejects, and does not ask again", async () => {
    renderAnalytics();
    await userEvent.click(await screen.findByRole("button", { name: "Rechazar todo" }));

    expect(screen.queryAllByTestId("script")).toHaveLength(0);
    expect(screen.queryByRole("region", { name: "Cookies" })).not.toBeInTheDocument();
    expect(storedConsent()).toEqual({ analytics: false, marketing: false });
  });

  it("reopens the banner from the footer's preferences control", async () => {
    window.localStorage.setItem("nexum_analytics_consent_v1", "denied");
    renderAnalytics();
    expect(screen.queryByRole("region", { name: "Cookies" })).not.toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event(CONSENT_RESET_EVENT));
    });

    expect(await screen.findByRole("region", { name: "Cookies" })).toBeInTheDocument();
  });

  it("renders nothing at all — no banner — when no measurement id is configured", () => {
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    renderAnalytics();

    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    expect(screen.queryAllByTestId("script")).toHaveLength(0);
  });
});

describe("<Analytics /> — Google Tag Manager", () => {
  function scriptIds(): (string | undefined)[] {
    return screen.queryAllByTestId("script").map((node) => node.dataset["id"] ?? node.dataset["src"]);
  }

  /** The consent updates the banner sent, as plain arrays. */
  function consentUpdates(): unknown[][] {
    return (window.dataLayer ?? [])
      .filter((entry): entry is IArguments => Object.prototype.toString.call(entry) === "[object Arguments]")
      .map((entry) => Array.from(entry, (value: unknown) => value))
      .filter((command) => command[0] === "consent" && command[1] === "update");
  }

  beforeEach(() => {
    // The root layout's head script creates the dataLayer before hydration.
    window.dataLayer = [];
  });

  afterEach(() => {
    Reflect.deleteProperty(window, "dataLayer");
  });

  it("never loads the container itself — the layout's head script does, under Consent Mode", async () => {
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
    renderAnalytics();

    expect(await screen.findByRole("region", { name: "Cookies" })).toBeInTheDocument();
    expect(scriptIds()).toEqual([]);
  });

  it("grants consent to the container when the visitor accepts", async () => {
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
    renderAnalytics();

    await userEvent.click(await screen.findByRole("button", { name: "Aceptar todo" }));

    expect(consentUpdates()).toEqual([
      [
        "consent",
        "update",
        { ad_storage: "granted", analytics_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" },
      ],
    ]);
  });

  it("keeps consent denied for a visitor who rejects", async () => {
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
    renderAnalytics();

    await userEvent.click(await screen.findByRole("button", { name: "Rechazar todo" }));

    expect(consentUpdates()).toEqual([
      [
        "consent",
        "update",
        { ad_storage: "denied", analytics_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" },
      ],
    ]);
    expect(scriptIds()).toEqual([]);
  });

  it("asks about analytics and marketing separately, both off until switched on", async () => {
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
    renderAnalytics();

    await userEvent.click(await screen.findByRole("button", { name: "Personalizar" }));
    const analytics = screen.getByRole("checkbox", { name: /Análisis/ });
    const marketing = screen.getByRole("checkbox", { name: /Marketing/ });
    expect(analytics).not.toBeChecked();
    expect(marketing).not.toBeChecked();

    await userEvent.click(analytics);
    await userEvent.click(screen.getByRole("button", { name: "Guardar selección" }));

    expect(consentUpdates()).toEqual([
      [
        "consent",
        "update",
        { ad_storage: "denied", analytics_storage: "granted", ad_user_data: "denied", ad_personalization: "denied" },
      ],
    ]);
    expect(storedConsent()).toEqual({ analytics: true, marketing: false });
    expect(window.dataLayer).toContainEqual({
      event: "cookie_consent_update",
      analytics_storage: "granted",
      ad_storage: "denied",
    });
  });

  it("loads a direct GA4 tag on analytics consent alone", async () => {
    renderAnalytics();

    await userEvent.click(await screen.findByRole("button", { name: "Personalizar" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Análisis/ }));
    await userEvent.click(screen.getByRole("button", { name: "Guardar selección" }));

    expect(scriptSources()).toContain("https://www.googletagmanager.com/gtag/js?id=G-TEST1234");
  });

  it("reads the answer stored before the choice was split as consent to both", () => {
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
    window.localStorage.setItem("nexum_analytics_consent_v1", "granted");
    renderAnalytics();

    expect(screen.queryByRole("region", { name: "Cookies" })).not.toBeInTheDocument();
  });

  it("ignores a malformed container id instead of inlining it", async () => {
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-1');alert(1)//";
    renderAnalytics();

    // Nothing valid is configured, so there is nothing to ask about either.
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    expect(scriptIds()).toEqual([]);
  });
});

describe("<Analytics /> — Tag Manager owns the ad pixels", () => {
  const reload = vi.fn();
  const realLocation = window.location;

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
    window.dataLayer = [];
    reload.mockReset();
    Object.defineProperty(window, "location", { configurable: true, value: { ...realLocation, reload } });
  });

  afterEach(() => {
    delete window.dataLayer;
    Reflect.deleteProperty(window, "ttq");
    Object.defineProperty(window, "location", { configurable: true, value: realLocation });
  });

  it("loads no TikTok pixel itself, even with the old pixel id still set — the container does", async () => {
    process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID = "DBP2DK3C77U4J2JR62UG";
    const load = vi.fn();
    Object.assign(window, { ttq: { load, page: vi.fn(), track: vi.fn() } });
    renderAnalytics();

    await userEvent.click(await screen.findByRole("button", { name: "Aceptar todo" }));

    expect(load).not.toHaveBeenCalled();
  });

  it("asks only when a cookie-setting tracker is configured: a stale pixel id alone is none", () => {
    delete process.env.NEXT_PUBLIC_GTM_ID;
    process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID = "DBP2DK3C77U4J2JR62UG";
    renderAnalytics();

    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  it("tells the container the answer, as a consent update and a cookie_consent_update event", async () => {
    renderAnalytics();
    await userEvent.click(await screen.findByRole("button", { name: "Aceptar todo" }));

    expect(window.dataLayer).toContainEqual({
      event: "cookie_consent_update",
      analytics_storage: "granted",
      ad_storage: "granted",
    });
  });

  it("reloads to unload the container's tags when an earlier accept is withdrawn from the footer", async () => {
    window.localStorage.setItem("nexum_analytics_consent_v1", "granted");
    renderAnalytics();

    act(() => {
      window.dispatchEvent(new Event(CONSENT_RESET_EVENT));
    });
    await userEvent.click(await screen.findByRole("button", { name: "Rechazar todo" }));

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("reloads when only marketing is withdrawn, and starts the switches at the earlier answer", async () => {
    window.localStorage.setItem("nexum_consent_v2", JSON.stringify({ analytics: true, marketing: true }));
    renderAnalytics();

    act(() => {
      window.dispatchEvent(new Event(CONSENT_RESET_EVENT));
    });
    await userEvent.click(await screen.findByRole("button", { name: "Personalizar" }));
    expect(screen.getByRole("checkbox", { name: /Análisis/ })).toBeChecked();
    await userEvent.click(screen.getByRole("checkbox", { name: /Marketing/ }));
    await userEvent.click(screen.getByRole("button", { name: "Guardar selección" }));

    expect(reload).toHaveBeenCalledTimes(1);
    expect(storedConsent()).toEqual({ analytics: true, marketing: false });
  });

  it("does not reload a visitor whose first answer is a reject", async () => {
    renderAnalytics();
    await userEvent.click(await screen.findByRole("button", { name: "Rechazar todo" }));

    expect(reload).not.toHaveBeenCalled();
  });
});

describe("<Analytics /> — no Meta pixel, cookieless Umami", () => {
  function scriptIds(): (string | undefined)[] {
    return screen.queryAllByTestId("script").map((node) => node.dataset["id"] ?? node.dataset["src"]);
  }

  it("never loads a Meta pixel, even with its old id still set", async () => {
    process.env.NEXT_PUBLIC_META_PIXEL_ID = "1141781928804319";
    renderAnalytics();

    await userEvent.click(await screen.findByRole("button", { name: "Aceptar todo" }));

    expect(scriptIds()).not.toContain("meta-pixel");
  });

  it("loads cookieless Umami for everyone, without asking", () => {
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID = "4d5d0066-1606-4c32-bf7d-fa3b41e2b986";
    renderAnalytics();

    expect(scriptIds()).toEqual(["https://cloud.umami.is/script.js"]);
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });
});
