import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TRAFFIC_SOURCES, type TrafficSourceReport } from "@nexum/contracts";

import type { SearchParamValue } from "@/components/ui/segmented-control";
import esMessages from "../../../../../../../messages/es.json";

/**
 * "Sales by source" (NX-20). What is pinned: the page asks for whole UTC days,
 * draws the four sources the client named even at zero, keeps the
 * unattributed orders apart, fills the daily table day by day, and survives a
 * failed report with an error state instead of a crash. The translator is the
 * identity function, as on the overview page.
 */

const getTrafficSourceReport = vi.fn<(http: unknown, params: unknown) => Promise<TrafficSourceReport>>();

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));
vi.mock("@/lib/api/client", () => ({ createServerApiClient: async () => ({}) }));
vi.mock("@/lib/admin/http-adapter", () => ({ createAdminHttp: () => ({}) }));
vi.mock("@/lib/admin/api", () => ({
  getTrafficSourceReport: (http: unknown, params: unknown) => getTrafficSourceReport(http, params),
}));

const { default: AdminTrafficSourcesPage } = await import("./page");

function report(overrides: Partial<TrafficSourceReport> = {}): TrafficSourceReport {
  return {
    from: "2026-11-01T00:00:00.000Z",
    to: "2026-11-04T00:00:00.000Z",
    currency: "EUR",
    sources: TRAFFIC_SOURCES.map((source) =>
      source === "TIKTOK"
        ? { source, visits: 120, checkouts: 6, orders: 4, revenue: 19_996 }
        : { source, visits: 0, checkouts: 0, orders: 0, revenue: 0 },
    ),
    daily: [{ day: "2026-11-02", source: "TIKTOK", visits: 120, orders: 4, revenue: 19_996 }],
    unattributed: { checkouts: 0, orders: 0, revenue: 0 },
    ...overrides,
  };
}

function renderPage(ui: ReactNode) {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

async function renderSources(searchParams: Record<string, SearchParamValue> = {}) {
  return renderPage(
    await AdminTrafficSourcesPage({
      params: Promise.resolve({ locale: "es" }),
      searchParams: Promise.resolve(searchParams),
    }),
  );
}

describe("AdminTrafficSourcesPage", () => {
  beforeEach(() => {
    getTrafficSourceReport.mockReset();
    getTrafficSourceReport.mockResolvedValue(report());
  });

  it("asks for whole UTC days — an exact range includes both of its days", async () => {
    await renderSources({ from: "2026-11-01", to: "2026-11-03" });

    expect(getTrafficSourceReport).toHaveBeenCalledWith(expect.anything(), {
      from: "2026-11-01T00:00:00.000Z",
      to: "2026-11-04T00:00:00.000Z",
      currency: "EUR",
    });
  });

  it("draws the named sources even at zero, and hides the quiet others", async () => {
    await renderSources({ from: "2026-11-01", to: "2026-11-03" });

    const cards = within(screen.getByTestId("traffic-source-cards"));
    for (const key of [
      "sources.TIKTOK",
      "sources.INSTAGRAM",
      "sources.FACEBOOK",
      "sources.ORGANIC_SEARCH",
      "sources.AI_ASSISTANT",
    ]) {
      expect(cards.getByRole("heading", { name: key })).toBeInTheDocument();
    }
    expect(cards.queryByRole("heading", { name: "sources.TELEGRAM" })).not.toBeInTheDocument();
  });

  it("fills the daily table with every day of the range, newest first", async () => {
    await renderSources({ from: "2026-11-01", to: "2026-11-03" });

    const rows = within(screen.getByTestId("traffic-daily")).getAllByRole("row");
    // Header plus three days.
    expect(rows).toHaveLength(4);
    expect(rows[2]).toHaveTextContent("120");
  });

  it("states the unattributed orders apart, only when there are some", async () => {
    await renderSources();
    expect(screen.queryByTestId("traffic-unattributed")).not.toBeInTheDocument();

    getTrafficSourceReport.mockResolvedValue(
      report({ unattributed: { checkouts: 3, orders: 2, revenue: 9_998 } }),
    );
    await renderSources();
    expect(screen.getByTestId("traffic-unattributed")).toHaveTextContent("unattributed");
  });

  it("shows the UTM guide with ready-to-copy links", async () => {
    await renderSources();
    expect(within(screen.getByTestId("utm-examples")).getAllByRole("listitem")).toHaveLength(5);
  });

  it("renders an error state, not a crash, when the report fails", async () => {
    getTrafficSourceReport.mockRejectedValue(new Error("ECONNREFUSED"));

    await renderSources();

    expect(screen.queryByTestId("traffic-source-cards")).not.toBeInTheDocument();
    expect(screen.getByText("errorTitle")).toBeInTheDocument();
  });
});
