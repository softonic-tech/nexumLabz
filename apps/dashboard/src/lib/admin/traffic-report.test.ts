import { describe, expect, it } from "vitest";
import { TRAFFIC_SOURCES, type TrafficSourceReport } from "@nexum/contracts";

import {
  averageOrderValue,
  conversionRate,
  dailyRows,
  dayString,
  lastDayOf,
  reportTotals,
  resolveSourceWindow,
  visibleSources,
} from "./traffic-report";

const NOW = new Date("2026-11-10T15:30:00.000Z");

function report(overrides: Partial<TrafficSourceReport> = {}): TrafficSourceReport {
  return {
    from: "2026-11-04T00:00:00.000Z",
    to: "2026-11-11T00:00:00.000Z",
    currency: "EUR",
    sources: TRAFFIC_SOURCES.map((source) => ({ source, visits: 0, checkouts: 0, orders: 0, revenue: 0 })),
    daily: [],
    unattributed: { checkouts: 0, orders: 0, revenue: 0 },
    ...overrides,
  };
}

describe("resolveSourceWindow", () => {
  it("defaults to the last 30 whole UTC days, today included", () => {
    const window = resolveSourceWindow({}, NOW);
    expect(window.days).toBe(30);
    expect(window.to.toISOString()).toBe("2026-11-11T00:00:00.000Z");
    expect(window.from.toISOString()).toBe("2026-10-12T00:00:00.000Z");
  });

  it("takes a preset, and ignores one that is not on the list", () => {
    expect(resolveSourceWindow({ days: "7" }, NOW).from.toISOString()).toBe("2026-11-04T00:00:00.000Z");
    expect(resolveSourceWindow({ days: "45" }, NOW).days).toBe(30);
  });

  it("takes an exact range with both days included", () => {
    const window = resolveSourceWindow({ from: "2026-11-01", to: "2026-11-03" }, NOW);
    expect(window.days).toBeNull();
    expect(window.from.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(window.to.toISOString()).toBe("2026-11-04T00:00:00.000Z");
    expect(dayString(lastDayOf(window))).toBe("2026-11-03");
  });

  it("falls back to the preset for a reversed, malformed or over-long range", () => {
    expect(resolveSourceWindow({ from: "2026-11-05", to: "2026-11-01" }, NOW).days).toBe(30);
    expect(resolveSourceWindow({ from: "yesterday", to: "2026-11-01" }, NOW).days).toBe(30);
    expect(resolveSourceWindow({ from: "2024-01-01", to: "2026-11-01" }, NOW).days).toBe(30);
  });
});

describe("visibleSources", () => {
  it("always shows the sources the client named, and others only with activity", () => {
    const sources = report().sources.map((row) =>
      row.source === "TELEGRAM" ? { ...row, visits: 3 } : row,
    );
    expect(visibleSources(report({ sources })).map((row) => row.source)).toEqual([
      "TIKTOK",
      "INSTAGRAM",
      "FACEBOOK",
      "ORGANIC_SEARCH",
      "AI_ASSISTANT",
      "TELEGRAM",
    ]);
  });
});

describe("reportTotals and the ratios", () => {
  it("adds the unattributed orders to the totals, so revenue matches the overview", () => {
    const sources = report().sources.map((row) =>
      row.source === "TIKTOK" ? { ...row, visits: 100, checkouts: 6, orders: 4, revenue: 20_000 } : row,
    );
    expect(
      reportTotals(report({ sources, unattributed: { checkouts: 2, orders: 1, revenue: 5_000 } })),
    ).toEqual({ visits: 100, checkouts: 8, orders: 5, revenue: 25_000 });
  });

  it("reports no rate rather than 0 % or NaN over nothing", () => {
    expect(conversionRate(3, 0)).toBeNull();
    expect(conversionRate(4, 100)).toBe(0.04);
    expect(averageOrderValue(0, 0)).toBeNull();
    expect(averageOrderValue(10_001, 2)).toBe(5_001);
  });
});

describe("dailyRows", () => {
  const window = resolveSourceWindow({ from: "2026-11-01", to: "2026-11-03" }, NOW);
  const withDaily = report({
    daily: [
      { day: "2026-11-01", source: "TIKTOK", visits: 10, orders: 1, revenue: 4_999 },
      { day: "2026-11-01", source: "INSTAGRAM", visits: 5, orders: 0, revenue: 0 },
      { day: "2026-11-03", source: "TIKTOK", visits: 2, orders: 0, revenue: 0 },
    ],
  });

  it("zero-fills every day of the window, newest first, summing every source", () => {
    expect(dailyRows(withDaily, window, null)).toEqual([
      { day: "2026-11-03", visits: 2, orders: 0, revenue: 0 },
      { day: "2026-11-02", visits: 0, orders: 0, revenue: 0 },
      { day: "2026-11-01", visits: 15, orders: 1, revenue: 4_999 },
    ]);
  });

  it("narrows to one source", () => {
    expect(dailyRows(withDaily, window, "INSTAGRAM").map((row) => row.visits)).toEqual([0, 0, 5]);
  });

  it("counts unattributed orders under every source together, never under one", () => {
    const withUnattributed = report({
      daily: [...withDaily.daily, { day: "2026-11-02", source: null, visits: 0, orders: 2, revenue: 9_000 }],
    });
    expect(dailyRows(withUnattributed, window, null)[1]).toEqual({
      day: "2026-11-02",
      visits: 0,
      orders: 2,
      revenue: 9_000,
    });
    expect(dailyRows(withUnattributed, window, "TIKTOK")[1]?.orders).toBe(0);
  });
});
