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

  it("explains how to connect Umami when no share URL is set (a blank variable counts as unset)", async () => {
    setEnv({ UMAMI_SHARE_URL: "" });

    renderWithIntl(await AdminAnalyticsPage());

    expect(screen.getByText("notConfigured")).toBeInTheDocument();
    expect(screen.queryByTitle("frameTitle")).not.toBeInTheDocument();
  });
});
