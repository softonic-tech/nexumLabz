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
  process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-TEST1234";
});

afterEach(() => {
  delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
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
