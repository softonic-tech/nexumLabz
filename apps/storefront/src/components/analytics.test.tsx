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

const { Analytics } = await import("./analytics");

function renderAnalytics() {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <Analytics />
    </NextIntlClientProvider>,
  );
}

function scriptSources(): (string | undefined)[] {
  return screen.queryAllByTestId("script").map((node) => node.dataset["src"]);
}

beforeEach(() => {
  window.localStorage.clear();
  // Most cases are about the banner itself, after the age gate was answered.
  window.localStorage.setItem("nexum_age_gate_ok_v2", "1");
  process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST1234";
});

afterEach(() => {
  delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
  delete process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID;
  delete process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID;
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
    window.localStorage.removeItem("nexum_age_gate_ok_v2");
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
    await userEvent.click(await screen.findByRole("button", { name: "Aceptar" }));

    expect(scriptSources()).toContain("https://www.googletagmanager.com/gtag/js?id=G-TEST1234");
    expect(screen.queryByRole("region", { name: "Cookies" })).not.toBeInTheDocument();
    expect(window.localStorage.getItem("nexum_analytics_consent_v1")).toBe("granted");
  });

  it("loads nothing when the visitor rejects, and does not ask again", async () => {
    renderAnalytics();
    await userEvent.click(await screen.findByRole("button", { name: "Rechazar" }));

    expect(screen.queryAllByTestId("script")).toHaveLength(0);
    expect(screen.queryByRole("region", { name: "Cookies" })).not.toBeInTheDocument();
    expect(window.localStorage.getItem("nexum_analytics_consent_v1")).toBe("denied");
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

describe("<Analytics /> — pixels and Umami", () => {
  function scriptIds(): (string | undefined)[] {
    return screen.queryAllByTestId("script").map((node) => node.dataset["id"] ?? node.dataset["src"]);
  }

  it("loads the Meta and TikTok pixels only after the visitor accepts", async () => {
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    process.env.NEXT_PUBLIC_META_PIXEL_ID = "1141781928804319";
    process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID = "DB8ASIRC77UC7FTGKS60";
    renderAnalytics();

    expect(await screen.findByRole("region", { name: "Cookies" })).toBeInTheDocument();
    expect(scriptIds()).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Aceptar" }));

    expect(scriptIds()).toEqual(expect.arrayContaining(["meta-pixel", "tiktok-pixel"]));
  });

  it("loads cookieless Umami for everyone, without asking", () => {
    delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID = "4d5d0066-1606-4c32-bf7d-fa3b41e2b986";
    renderAnalytics();

    expect(scriptIds()).toEqual(["https://cloud.umami.is/script.js"]);
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });
});
