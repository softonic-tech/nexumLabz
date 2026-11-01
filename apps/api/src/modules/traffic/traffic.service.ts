import { Inject, Injectable } from "@nestjs/common";
import { z } from "zod";
import { Prisma } from "@nexum/db";
import {
  TRAFFIC_SOURCES,
  classifyTrafficSource,
  trafficSourceSchema,
  type TrafficSignals,
  type TrafficSource,
  type TrafficSourceDaily,
  type TrafficSourceReport,
  type TrafficSourceStats,
} from "@nexum/contracts";

import { PrismaService } from "../prisma/prisma.service";
import { REVENUE_STATUSES, toMinorTotal } from "../admin/admin-metrics.service";

/**
 * SALES AND VISITS BY TRAFFIC SOURCE (roadmap NX-20).
 *
 * Two halves, both first-party and both bucketed by the ONE classifier in
 * `@nexum/contracts`:
 *
 *  - VISITS: `recordVisit` increments an anonymous per-day counter
 *    (`traffic_visit_daily`) for each landing the storefront reports. No
 *    visitor id, IP, user agent or URL is stored — only (day, source) += 1.
 *  - SALES: the order carries the source classified at checkout
 *    (`order.trafficSource`), so revenue is read straight off `order` with the
 *    SAME revenue rule as the admin overview (`REVENUE_STATUSES`, net of
 *    refunds) and the same UTC day boundary as its revenue series.
 *
 * WHY NOT UMAMI'S API, which the roadmap first suggested: Umami buckets
 * referrers by its own rules, so its "Instagram" and this report's
 * "Instagram" would never quite agree, and reading it needs credentials and an
 * API version this repository cannot test against. One classifier for both
 * halves is what makes "visits → orders" a ratio of like with like.
 */

/** Only raw SQL is used, which is what lets a test hand this a fake client. */
type TrafficPrismaClient = Pick<PrismaService, "$queryRaw" | "$executeRaw">;

const bigintish = z.union([z.bigint(), z.number(), z.null()]);

const sourceTotalsRowSchema = z
  .object({
    source: trafficSourceSchema.nullable(),
    checkouts: bigintish,
    orders: bigintish,
    revenue: bigintish,
  })
  .strict();

const dailyOrdersRowSchema = z
  .object({
    day: z.string(),
    /** Null: orders with no recorded source, kept so the day rows add up to the totals. */
    source: trafficSourceSchema.nullable(),
    orders: bigintish,
    revenue: bigintish,
  })
  .strict();

const dailyVisitsRowSchema = z
  .object({
    day: z.string(),
    source: trafficSourceSchema,
    visits: z.number().int(),
  })
  .strict();

export interface TrafficWindow {
  readonly from: Date;
  readonly to: Date;
  readonly currency: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** `YYYY-MM-DD` of a UTC instant. */
function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * The first UTC day NOT in the window. Visits are day-granular, so a window
 * ending exactly at a UTC midnight (what the dashboard sends) stops before
 * that day; one ending mid-day includes the day it ends in.
 */
function exclusiveEndDay(to: Date): string {
  const midnight = to.getTime() % DAY_MS === 0;
  return utcDay(midnight ? to : new Date(to.getTime() + DAY_MS));
}

function count(value: bigint | number | null): number {
  return toMinorTotal(value);
}

@Injectable()
export class TrafficService {
  constructor(@Inject(PrismaService) private readonly prisma: TrafficPrismaClient) {}

  /**
   * Count one landing. Atomic (`ON CONFLICT … DO UPDATE`), so two first
   * visits of the day cannot race into a unique-key violation. Returns the
   * source it was counted under — handy for the storefront's own debugging and
   * the only thing the response says.
   */
  async recordVisit(signals: TrafficSignals): Promise<TrafficSource> {
    const source = classifyTrafficSource(signals);
    await this.prisma.$executeRaw(Prisma.sql`
      INSERT INTO "traffic_visit_daily" ("day", "source", "visits")
      VALUES ((now() AT TIME ZONE 'UTC')::date, ${source}::"TrafficSource", 1)
      ON CONFLICT ("day", "source")
      DO UPDATE SET "visits" = "traffic_visit_daily"."visits" + 1
    `);
    return source;
  }

  /**
   * The report: one row per source (zeros included, `TRAFFIC_SOURCES` order),
   * a sparse daily series, and the unattributed remainder.
   *
   * Money aggregates cast `::bigint` inside AND outside the SUM, exactly like
   * `AdminMetricsService` and for the reasons it documents (integer overflow
   * inside, a NUMERIC result type outside).
   */
  async report(window: TrafficWindow): Promise<TrafficSourceReport> {
    const statuses = REVENUE_STATUSES.map((status) => status);
    const fromDay = utcDay(window.from);
    const toDayExclusive = exclusiveEndDay(window.to);

    const [totalsRaw, dailyOrdersRaw, dailyVisitsRaw] = await Promise.all([
      this.prisma.$queryRaw<unknown>(Prisma.sql`
        SELECT
          "trafficSource"::text AS "source",
          COUNT(*)::bigint AS "checkouts",
          COUNT(*) FILTER (WHERE "status"::text = ANY(${statuses}))::bigint AS "orders",
          COALESCE(
            SUM("grandTotal"::bigint - "refundedTotal"::bigint)
              FILTER (WHERE "status"::text = ANY(${statuses})),
            0
          )::bigint AS "revenue"
        FROM "order"
        WHERE "placedAt" >= ${window.from}
          AND "placedAt" <  ${window.to}
          AND "currency"  = ${window.currency}
        GROUP BY "trafficSource"
      `),
      this.prisma.$queryRaw<unknown>(Prisma.sql`
        SELECT
          to_char(date_trunc('day', "placedAt"), 'YYYY-MM-DD') AS "day",
          "trafficSource"::text AS "source",
          COUNT(*)::bigint AS "orders",
          COALESCE(SUM("grandTotal"::bigint - "refundedTotal"::bigint), 0)::bigint AS "revenue"
        FROM "order"
        WHERE "placedAt" >= ${window.from}
          AND "placedAt" <  ${window.to}
          AND "currency"  = ${window.currency}
          AND "status"::text = ANY(${statuses})
        GROUP BY 1, 2
        ORDER BY 1
      `),
      this.prisma.$queryRaw<unknown>(Prisma.sql`
        SELECT
          to_char("day", 'YYYY-MM-DD') AS "day",
          "source"::text AS "source",
          "visits"
        FROM "traffic_visit_daily"
        WHERE "day" >= ${fromDay}::date
          AND "day" <  ${toDayExclusive}::date
        ORDER BY "day"
      `),
    ]);

    const totals = z.array(sourceTotalsRowSchema).parse(totalsRaw);
    const dailyOrders = z.array(dailyOrdersRowSchema).parse(dailyOrdersRaw);
    const dailyVisits = z.array(dailyVisitsRowSchema).parse(dailyVisitsRaw);

    const visitsBySource = new Map<TrafficSource, number>();
    for (const row of dailyVisits) {
      visitsBySource.set(row.source, (visitsBySource.get(row.source) ?? 0) + row.visits);
    }

    const sources: TrafficSourceStats[] = TRAFFIC_SOURCES.map((source) => {
      const row = totals.find((entry) => entry.source === source);
      return {
        source,
        visits: visitsBySource.get(source) ?? 0,
        checkouts: count(row?.checkouts ?? null),
        orders: count(row?.orders ?? null),
        revenue: toMinorTotal(row?.revenue ?? null),
      };
    });

    const unattributedRow = totals.find((entry) => entry.source === null);

    // Merge the two sparse series on (day, source); a null source is the
    // unattributed orders, which have no visits to merge with.
    const daily = new Map<string, TrafficSourceDaily>();
    const key = (day: string, source: TrafficSource | null): string => `${day}|${source ?? "-"}`;
    const rank = (source: TrafficSource | null): number =>
      source === null ? TRAFFIC_SOURCES.length : TRAFFIC_SOURCES.indexOf(source);
    for (const row of dailyVisits) {
      daily.set(key(row.day, row.source), {
        day: row.day,
        source: row.source,
        visits: row.visits,
        orders: 0,
        revenue: 0,
      });
    }
    for (const row of dailyOrders) {
      const existing = daily.get(key(row.day, row.source));
      daily.set(key(row.day, row.source), {
        day: row.day,
        source: row.source,
        visits: existing?.visits ?? 0,
        orders: count(row.orders),
        revenue: toMinorTotal(row.revenue),
      });
    }

    return {
      from: window.from.toISOString(),
      to: window.to.toISOString(),
      currency: window.currency,
      sources,
      daily: [...daily.values()].sort((a, b) =>
        a.day === b.day ? rank(a.source) - rank(b.source) : a.day < b.day ? -1 : 1,
      ),
      unattributed: {
        checkouts: count(unattributedRow?.checkouts ?? null),
        orders: count(unattributedRow?.orders ?? null),
        revenue: toMinorTotal(unattributedRow?.revenue ?? null),
      },
    };
  }
}
