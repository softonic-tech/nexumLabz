import type { TrafficSource, TrafficSourceReport, TrafficSourceStats } from "@nexum/contracts";

/**
 * The pure half of the "sales by source" page (NX-20): which window to ask
 * for, which sources get a card, and the daily rows. Kept out of the page so
 * every rule here is unit-tested without rendering anything.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** The presets, as on the overview page. 90 stays well inside the API's 366-day cap. */
export const SOURCE_WINDOW_DAYS = [7, 30, 90] as const;
export type SourceWindowDays = (typeof SOURCE_WINDOW_DAYS)[number];
export const DEFAULT_SOURCE_WINDOW_DAYS: SourceWindowDays = 30;
const MAX_RANGE_DAYS = 366;

/**
 * The sources the client named — the original four, then ChatGPT / AI
 * assistants — always shown, even at zero, so a quiet week reads as zero
 * rather than missing.
 */
export const PRIMARY_SOURCES: readonly TrafficSource[] = [
  "TIKTOK",
  "INSTAGRAM",
  "FACEBOOK",
  "ORGANIC_SEARCH",
  "AI_ASSISTANT",
];

export interface SourceWindow {
  /** Inclusive, a UTC midnight. */
  readonly from: Date;
  /** EXCLUSIVE, a UTC midnight — the API's visit counter is day-granular, so whole days on both halves. */
  readonly to: Date;
  /** The preset in use, or null for an exact range. */
  readonly days: SourceWindowDays | null;
}

function utcMidnight(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function parseDay(raw: string | undefined): Date | null {
  if (raw === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const date = new Date(`${raw}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * `?from=YYYY-MM-DD&to=YYYY-MM-DD` (both days included) when both are valid and
 * in order, else the `?days=` preset ending today. An unusable URL falls back
 * silently to the default rather than reaching the API, like the overview page.
 */
export function resolveSourceWindow(
  params: { readonly days?: string | undefined; readonly from?: string | undefined; readonly to?: string | undefined },
  now: Date = new Date(),
): SourceWindow {
  const fromDay = parseDay(params.from);
  const toDay = parseDay(params.to);
  if (fromDay !== null && toDay !== null && fromDay.getTime() <= toDay.getTime()) {
    const to = new Date(toDay.getTime() + DAY_MS);
    if ((to.getTime() - fromDay.getTime()) / DAY_MS <= MAX_RANGE_DAYS) {
      return { from: fromDay, to, days: null };
    }
  }

  const parsed = Number(params.days);
  const days = (SOURCE_WINDOW_DAYS as readonly number[]).includes(parsed)
    ? (parsed as SourceWindowDays)
    : DEFAULT_SOURCE_WINDOW_DAYS;
  const to = new Date(utcMidnight(now).getTime() + DAY_MS);
  return { from: new Date(to.getTime() - days * DAY_MS), to, days };
}

/** `YYYY-MM-DD` for a `<input type="date">` and for the daily rows. */
export function dayString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The last day INSIDE the window (its `to` is exclusive). */
export function lastDayOf(window: SourceWindow): Date {
  return new Date(window.to.getTime() - DAY_MS);
}

/** The cards to draw: the four named sources always, any other only once it has activity. */
export function visibleSources(report: TrafficSourceReport): readonly TrafficSourceStats[] {
  return report.sources.filter(
    (row) => PRIMARY_SOURCES.includes(row.source) || row.visits > 0 || row.checkouts > 0,
  );
}

export interface ReportTotals {
  readonly visits: number;
  readonly checkouts: number;
  readonly orders: number;
  readonly revenue: number;
}

/** Totals over every source PLUS the unattributed orders, so the revenue tile matches the overview's. */
export function reportTotals(report: TrafficSourceReport): ReportTotals {
  return report.sources.reduce<ReportTotals>(
    (sum, row) => ({
      visits: sum.visits + row.visits,
      checkouts: sum.checkouts + row.checkouts,
      orders: sum.orders + row.orders,
      revenue: sum.revenue + row.revenue,
    }),
    {
      visits: 0,
      checkouts: report.unattributed.checkouts,
      orders: report.unattributed.orders,
      revenue: report.unattributed.revenue,
    },
  );
}

/** Orders per visit, or null when there were no visits (a rate over nothing is not 0 %). */
export function conversionRate(orders: number, visits: number): number | null {
  return visits === 0 ? null : orders / visits;
}

/** Revenue per order, in minor units rounded half-up, or null with no orders. */
export function averageOrderValue(revenue: number, orders: number): number | null {
  return orders === 0 ? null : Math.round(revenue / orders);
}

export interface DailyRow {
  readonly day: string;
  readonly visits: number;
  readonly orders: number;
  readonly revenue: number;
}

/**
 * One row per day of the window, newest first, ZERO-FILLED — a day with no
 * visits is a fact worth seeing, not a gap. `source` narrows to one source;
 * null sums them all.
 */
export function dailyRows(
  report: TrafficSourceReport,
  window: SourceWindow,
  source: TrafficSource | null,
): readonly DailyRow[] {
  const byDay = new Map<string, DailyRow>();
  for (const point of report.daily) {
    if (source !== null && point.source !== source) continue;
    const existing = byDay.get(point.day);
    byDay.set(point.day, {
      day: point.day,
      visits: (existing?.visits ?? 0) + point.visits,
      orders: (existing?.orders ?? 0) + point.orders,
      revenue: (existing?.revenue ?? 0) + point.revenue,
    });
  }

  const rows: DailyRow[] = [];
  for (let time = window.to.getTime() - DAY_MS; time >= window.from.getTime(); time -= DAY_MS) {
    const day = dayString(new Date(time));
    rows.push(byDay.get(day) ?? { day, visits: 0, orders: 0, revenue: 0 });
  }
  return rows;
}
