import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { TRAFFIC_SOURCES, trafficSignalsSchema, trafficSourceReportSchema } from "@nexum/contracts";

import type { PrismaService } from "../prisma/prisma.service";
import { REVENUE_STATUSES } from "../admin/admin-metrics.service";
import { TrafficService } from "./traffic.service";

/** The two members of a `Prisma.Sql` these tests read (see admin-metrics.service.test.ts). */
interface SqlQuery {
  readonly strings: readonly string[];
  readonly values: readonly unknown[];
}

function sqlText(query: SqlQuery): string {
  return query.strings.join("?");
}

interface Canned {
  readonly totals?: unknown[];
  readonly dailyOrders?: unknown[];
  readonly dailyVisits?: unknown[];
}

function build(canned: Canned = {}) {
  const queries: SqlQuery[] = [];
  const executes: SqlQuery[] = [];
  const prisma = {
    $queryRaw: vi.fn(async (query: SqlQuery) => {
      queries.push(query);
      const text = sqlText(query);
      if (text.includes("traffic_visit_daily")) return canned.dailyVisits ?? [];
      if (text.includes("date_trunc")) return canned.dailyOrders ?? [];
      return canned.totals ?? [];
    }),
    $executeRaw: vi.fn(async (query: SqlQuery) => {
      executes.push(query);
      return 1;
    }),
  };
  return { service: new TrafficService(prisma as unknown as PrismaService), queries, executes };
}

const WINDOW = {
  from: new Date("2026-11-01T00:00:00.000Z"),
  to: new Date("2026-11-08T00:00:00.000Z"),
  currency: "EUR",
};

describe("TrafficService.recordVisit", () => {
  it("classifies on the server and increments that source's counter for today, atomically", async () => {
    const { service, executes } = build();

    const source = await service.recordVisit(trafficSignalsSchema.parse({ referrerHost: "l.instagram.com" }));

    expect(source).toBe("INSTAGRAM");
    expect(executes).toHaveLength(1);
    const text = sqlText(executes[0] as SqlQuery);
    expect(text).toContain('INSERT INTO "traffic_visit_daily"');
    expect(text).toContain("ON CONFLICT");
    expect(text).toContain('"visits" + 1');
    expect(executes[0]?.values).toEqual(["INSTAGRAM"]);
  });

  it("counts a landing with no signals as DIRECT", async () => {
    const { service } = build();
    expect(await service.recordVisit(trafficSignalsSchema.parse({}))).toBe("DIRECT");
  });
});

describe("TrafficService.report", () => {
  it("returns every source in display order, zeros included, and a contract-valid payload", async () => {
    const { service } = build();

    const report = await service.report(WINDOW);

    expect(report.sources.map((row) => row.source)).toEqual([...TRAFFIC_SOURCES]);
    expect(report.sources.every((row) => row.visits === 0 && row.orders === 0)).toBe(true);
    expect(trafficSourceReportSchema.safeParse(report).success).toBe(true);
  });

  it("sums visits per source across days and reads sales off the order rows", async () => {
    const { service } = build({
      totals: [
        { source: "TIKTOK", checkouts: 5n, orders: 3n, revenue: 14_997n },
        { source: "INSTAGRAM", checkouts: 1n, orders: 0n, revenue: 0n },
        { source: null, checkouts: 4n, orders: 4n, revenue: 20_000n },
      ],
      dailyOrders: [{ day: "2026-11-02", source: "TIKTOK", orders: 3n, revenue: 14_997n }],
      dailyVisits: [
        { day: "2026-11-01", source: "TIKTOK", visits: 40 },
        { day: "2026-11-02", source: "TIKTOK", visits: 60 },
        { day: "2026-11-02", source: "INSTAGRAM", visits: 25 },
      ],
    });

    const report = await service.report(WINDOW);
    const tiktok = report.sources.find((row) => row.source === "TIKTOK");

    expect(tiktok).toEqual({ source: "TIKTOK", visits: 100, checkouts: 5, orders: 3, revenue: 14_997 });
    expect(report.sources.find((row) => row.source === "INSTAGRAM")?.visits).toBe(25);
    // Orders with no recorded source are reported apart, never folded into DIRECT.
    expect(report.unattributed).toEqual({ checkouts: 4, orders: 4, revenue: 20_000 });
    expect(report.sources.find((row) => row.source === "DIRECT")?.orders).toBe(0);
  });

  it("merges the daily visits and orders on (day, source), ascending", async () => {
    const { service } = build({
      dailyOrders: [{ day: "2026-11-02", source: "TIKTOK", orders: 2n, revenue: 9_998n }],
      dailyVisits: [
        { day: "2026-11-02", source: "TIKTOK", visits: 60 },
        { day: "2026-11-01", source: "INSTAGRAM", visits: 7 },
      ],
    });

    const { daily } = await service.report(WINDOW);

    expect(daily).toEqual([
      { day: "2026-11-01", source: "INSTAGRAM", visits: 7, orders: 0, revenue: 0 },
      { day: "2026-11-02", source: "TIKTOK", visits: 60, orders: 2, revenue: 9_998 },
    ]);
  });

  it("keeps the unattributed orders in the daily series, last in their day", async () => {
    const { service, queries } = build({
      dailyOrders: [
        { day: "2026-11-02", source: null, orders: 1, revenue: 5_000 },
        { day: "2026-11-02", source: "TIKTOK", orders: 2, revenue: 9_998 },
      ],
    });

    const { daily } = await service.report(WINDOW);

    expect(daily).toEqual([
      { day: "2026-11-02", source: "TIKTOK", visits: 0, orders: 2, revenue: 9_998 },
      { day: "2026-11-02", source: null, visits: 0, orders: 1, revenue: 5_000 },
    ]);
    // No source filter on the daily orders query any more.
    const dailyQuery = queries.find((query) => sqlText(query).includes("date_trunc"));
    expect(sqlText(dailyQuery as SqlQuery)).not.toContain("IS NOT NULL");
  });

  it("uses the admin overview's revenue rule and bigint-safe sums", async () => {
    const { service, queries } = build();

    await service.report(WINDOW);

    const totals = queries.find((query) => sqlText(query).includes("GROUP BY \"trafficSource\""));
    expect(totals).toBeDefined();
    const text = sqlText(totals as SqlQuery);
    expect(text).toContain('"grandTotal"::bigint - "refundedTotal"::bigint');
    expect(text).toContain(")::bigint AS \"revenue\"");
    expect(totals?.values).toContainEqual([...REVENUE_STATUSES]);
    expect(totals?.values).toContain("EUR");
  });

  it("stops the visit days at a window ending on a UTC midnight, and includes a mid-day end's day", async () => {
    const midnight = build();
    await midnight.service.report(WINDOW);
    const midnightVisits = midnight.queries.find((query) => sqlText(query).includes("traffic_visit_daily"));
    expect(midnightVisits?.values).toEqual(["2026-11-01", "2026-11-08"]);

    const midday = build();
    await midday.service.report({ ...WINDOW, to: new Date("2026-11-07T15:30:00.000Z") });
    const middayVisits = midday.queries.find((query) => sqlText(query).includes("traffic_visit_daily"));
    expect(middayVisits?.values).toEqual(["2026-11-01", "2026-11-08"]);
  });
});
