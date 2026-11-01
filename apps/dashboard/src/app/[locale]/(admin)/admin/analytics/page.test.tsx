import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import esMessages from "../../../../../../messages/es.json";
import { resetServerEnvCache } from "@/lib/env";

function renderWithIntl(element: ReactElement) {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      {element}
    </NextIntlClientProvider>,
  );
}

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { default: AdminAnalyticsPage } = await import("./page");

const BASE = {
  API_INTERNAL_URL: "http://api.test",
  SESSION_SECRET: "x".repeat(32),
};

function setEnv(extra: Record<string, string | undefined>): void {
  for (const [key, value] of Object.entries({ ...BASE, ...extra })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetServerEnvCache();
}

afterEach(() => {
  delete process.env.UMAMI_SHARE_URL;
  resetServerEnvCache();
});

describe("AdminAnalyticsPage", () => {
  it("embeds the configured Umami share view, with a link out", async () => {
    setEnv({ UMAMI_SHARE_URL: "https://cloud.umami.is/share/abc123/nexumlabs.eu" });

    renderWithIntl(await AdminAnalyticsPage());

    expect(screen.getByTitle("frameTitle")).toHaveAttribute("src", "https://cloud.umami.is/share/abc123/nexumlabs.eu");
    expect(screen.getByRole("link", { name: /openInUmami/ })).toHaveAttribute("target", "_blank");
  });

  it("links to the by-source sales report beside the Umami view (NX-20)", async () => {
    setEnv({ UMAMI_SHARE_URL: "https://cloud.umami.is/share/abc123/nexumlabs.eu" });

    renderWithIntl(await AdminAnalyticsPage());

    const tabs = screen.getByRole("navigation", { name: "tabsLabel" });
    expect(tabs.querySelector('a[href="/admin/analytics/sources"]')).not.toBeNull();
    expect(tabs.querySelector('a[aria-current="page"]')).toHaveTextContent("tabUmami");
  });

  it("explains how to connect Umami when no share URL is set (a blank variable counts as unset)", async () => {
    setEnv({ UMAMI_SHARE_URL: "" });

    renderWithIntl(await AdminAnalyticsPage());

    expect(screen.getByText("notConfigured")).toBeInTheDocument();
    expect(screen.queryByTitle("frameTitle")).not.toBeInTheDocument();
  });
});
