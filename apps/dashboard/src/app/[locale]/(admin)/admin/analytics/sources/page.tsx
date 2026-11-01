import { getTranslations } from "next-intl/server";
import { formatAggregateMinor } from "@nexum/money";
import { TRAFFIC_SOURCES, trafficSourceSchema, type TrafficSource } from "@nexum/contracts";

import { AdminErrorState } from "@/components/admin/admin-error-state";
import { AnalyticsTabs } from "@/components/admin/analytics-tabs";
import { asLocale, formatDate } from "@/components/account/format";
import { PageTemplate } from "@/components/shell/page-template";
import { buttonClassName } from "@/components/ui/button";
import { Card, SectionHeader } from "@/components/ui/card";
import { single } from "@/components/ui/filter-bar";
import { MetricTile } from "@/components/ui/metric-tile";
import { AggregateMoney } from "@/components/ui/money";
import { SegmentedControl, type Segment, type SearchParamValue } from "@/components/ui/segmented-control";
import { getPathname } from "@/i18n/navigation";
import { getTrafficSourceReport } from "@/lib/admin/api";
import { intlLocale } from "@/lib/admin/discount-display";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import {
  SOURCE_WINDOW_DAYS,
  averageOrderValue,
  conversionRate,
  dailyRows,
  dayString,
  lastDayOf,
  reportTotals,
  resolveSourceWindow,
  visibleSources,
} from "@/lib/admin/traffic-report";
import { createServerApiClient } from "@/lib/api/client";

/**
 * "Ventas por fuente" — sales and visits per traffic source (roadmap NX-20,
 * the client's "apartado donde ponga tiktok, instagram, facebook, orgánico SEO,
 * y que dé datos de ventas generadas de cada fuente y los clicks en cada día").
 *
 * Built phone-first, because that is where the client reads it: one card per
 * source stacked on a phone, a grid on a desktop, and a day-by-day table of
 * one source at a time rather than a nine-column matrix nobody can read at
 * 360 px.
 *
 * Every figure comes from ONE API call (`/admin/analytics/traffic-sources`),
 * whose visits and orders are bucketed by the same classifier — so "visits →
 * orders" is a ratio of like with like. Ratios are derived HERE, from counts,
 * never stored.
 */

/** Same reporting currency, and for the same reason, as the overview page. */
const REPORTING_CURRENCY = "EUR";
const DAYS_PARAM = "days";
const FROM_PARAM = "from";
const TO_PARAM = "to";
const SOURCE_PARAM = "source";
const RANGE_PARAMS = [FROM_PARAM, TO_PARAM] as const;
const PATHNAME = "/admin/analytics/sources";

interface AdminTrafficSourcesPageProps {
  readonly params: Promise<{ locale: string }>;
  readonly searchParams: Promise<Record<string, SearchParamValue>>;
}

export default async function AdminTrafficSourcesPage({
  params,
  searchParams,
}: AdminTrafficSourcesPageProps) {
  const { locale: rawLocale } = await params;
  const query = await searchParams;
  const locale = asLocale(rawLocale);
  const t = await getTranslations("admin.trafficSources");
  const tTabs = await getTranslations("admin.analytics");

  const counts = new Intl.NumberFormat(intlLocale(locale));
  const percent = new Intl.NumberFormat(intlLocale(locale), {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const money = (amount: number): string =>
    formatAggregateMinor(amount, REPORTING_CURRENCY, locale);
  const rate = (value: number | null): string => (value === null ? t("noRate") : percent.format(value));

  const range = resolveSourceWindow({
    days: single(query[DAYS_PARAM]),
    from: single(query[FROM_PARAM]),
    to: single(query[TO_PARAM]),
  });
  const parsedSource = trafficSourceSchema.safeParse(single(query[SOURCE_PARAM]));
  const selectedSource: TrafficSource | null = parsedSource.success ? parsedSource.data : null;

  const label = (source: TrafficSource): string => t(`sources.${source}`);
  const windowSegments: readonly Segment[] = SOURCE_WINDOW_DAYS.map((days) => ({
    value: String(days),
    label: t(`window${days}d`),
  }));
  const sourceSegments: readonly Segment[] = [
    { value: null, label: t("allSources") },
    ...TRAFFIC_SOURCES.map((source) => ({ value: source, label: label(source) })),
  ];

  let report: Awaited<ReturnType<typeof getTrafficSourceReport>> | null = null;
  let failure: unknown = null;
  try {
    const http = createAdminHttp(await createServerApiClient());
    report = await getTrafficSourceReport(http, {
      from: range.from.toISOString(),
      to: range.to.toISOString(),
      currency: REPORTING_CURRENCY,
    });
  } catch (error) {
    failure = error;
  }

  const description =
    range.days === null
      ? t("descriptionRange", {
          from: formatDate(range.from.toISOString(), locale),
          to: formatDate(lastDayOf(range).toISOString(), locale),
        })
      : t("description", { days: range.days });

  return (
    <PageTemplate
      width="admin"
      title={t("title")}
      description={description}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <AnalyticsTabs
            current="sources"
            label={tTabs("tabsLabel")}
            sourcesLabel={tTabs("tabSources")}
            umamiLabel={tTabs("tabUmami")}
          />
          <SegmentedControl
            label={t("windowLabel")}
            segments={windowSegments}
            value={range.days === null ? undefined : String(range.days)}
            pathname={PATHNAME}
            param={DAYS_PARAM}
            searchParams={query}
            resets={RANGE_PARAMS}
          />
          {/* A native GET form, like the overview page's: an exact range is a URL. */}
          <form
            action={getPathname({ href: PATHNAME, locale: rawLocale })}
            method="GET"
            className="flex flex-wrap items-center gap-2"
            aria-label={t("exactRangeLabel")}
          >
            <label className="flex items-center gap-1.5 text-[13px] text-[var(--label-secondary)]">
              {t("fromLabel")}
              <input
                type="date"
                name={FROM_PARAM}
                defaultValue={dayString(range.from)}
                className="rounded-[var(--r-control)] border-0 bg-[var(--fill-tertiary)] px-2 py-1 text-[13px] text-[var(--label)]"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[13px] text-[var(--label-secondary)]">
              {t("toLabel")}
              <input
                type="date"
                name={TO_PARAM}
                defaultValue={dayString(lastDayOf(range))}
                className="rounded-[var(--r-control)] border-0 bg-[var(--fill-tertiary)] px-2 py-1 text-[13px] text-[var(--label)]"
              />
            </label>
            {selectedSource !== null && <input type="hidden" name={SOURCE_PARAM} value={selectedSource} />}
            <button type="submit" className={buttonClassName({ variant: "standard", size: "compact" })}>
              {t("applyRange")}
            </button>
          </form>
        </div>
      }
    >
      {report === null ? (
        <AdminErrorState cause={failure} title={t("errorTitle")} />
      ) : (
        <div className="grid gap-5">
          {(() => {
            const totals = reportTotals(report);
            return (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="traffic-totals">
                <MetricTile
                  label={t("totalVisits")}
                  value={{ kind: "text", value: counts.format(totals.visits) }}
                  footnote={t("totalVisitsHint")}
                />
                <MetricTile
                  label={t("totalOrders")}
                  value={{ kind: "text", value: counts.format(totals.orders) }}
                  footnote={t("totalOrdersHint", { checkouts: counts.format(totals.checkouts) })}
                />
                <MetricTile
                  label={t("totalRevenue")}
                  value={{ kind: "money", amountMinor: totals.revenue, currency: REPORTING_CURRENCY, locale }}
                  footnote={t("totalRevenueHint")}
                />
                <MetricTile
                  label={t("conversion")}
                  value={{ kind: "text", value: rate(conversionRate(totals.orders, totals.visits)) }}
                  footnote={t("conversionHint")}
                />
              </div>
            );
          })()}

          {report.unattributed.orders > 0 && (
            <p
              className="m-0 rounded-[var(--r-card)] bg-[var(--fill-tertiary)] px-[var(--card-p)] py-2 text-[13px] leading-5 text-[var(--label-secondary)]"
              data-testid="traffic-unattributed"
            >
              {t("unattributed", {
                orders: report.unattributed.orders,
                amount: money(report.unattributed.revenue),
              })}
            </p>
          )}

          <section aria-labelledby="traffic-by-source" className="grid gap-3">
            <SectionHeader id="traffic-by-source" title={t("bySourceTitle")} />
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="traffic-source-cards">
              {visibleSources(report).map((row) => (
                <li key={row.source}>
                  <Card title={label(row.source)} titleAs="h3" className="h-full">
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]">
                      <dt className="text-[var(--label-secondary)]">{t("visits")}</dt>
                      <dd className="m-0 text-end font-medium tabular-nums text-[var(--label)]">
                        {counts.format(row.visits)}
                      </dd>
                      <dt className="text-[var(--label-secondary)]">{t("checkouts")}</dt>
                      <dd className="m-0 text-end tabular-nums text-[var(--label)]">
                        {counts.format(row.checkouts)}
                      </dd>
                      <dt className="text-[var(--label-secondary)]">{t("orders")}</dt>
                      <dd className="m-0 text-end font-medium tabular-nums text-[var(--label)]">
                        {counts.format(row.orders)}
                      </dd>
                      <dt className="text-[var(--label-secondary)]">{t("revenue")}</dt>
                      <dd className="m-0 text-end font-semibold tabular-nums text-[var(--label)]">
                        <AggregateMoney amountMinor={row.revenue} currency={REPORTING_CURRENCY} locale={locale} />
                      </dd>
                      <dt className="text-[var(--label-secondary)]">{t("conversionShort")}</dt>
                      <dd className="m-0 text-end tabular-nums text-[var(--label)]">
                        {rate(conversionRate(row.orders, row.visits))}
                      </dd>
                      <dt className="text-[var(--label-secondary)]">{t("averageOrder")}</dt>
                      <dd className="m-0 text-end tabular-nums text-[var(--label)]">
                        {(() => {
                          const average = averageOrderValue(row.revenue, row.orders);
                          return average === null ? t("noRate") : money(average);
                        })()}
                      </dd>
                    </dl>
                  </Card>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="traffic-daily" className="grid gap-3">
            <SectionHeader id="traffic-daily" title={t("dailyTitle")} />
            {/* Scrolls sideways on a phone rather than wrapping nine pills. */}
            <div className="-mx-1 overflow-x-auto px-1">
              <SegmentedControl
                label={t("dailySourceLabel")}
                segments={sourceSegments}
                value={selectedSource ?? undefined}
                pathname={PATHNAME}
                param={SOURCE_PARAM}
                searchParams={query}
              />
            </div>
            {(() => {
              const rows = dailyRows(report, range, selectedSource);
              const peak = rows.reduce((max, row) => Math.max(max, row.visits), 0);
              return (
                <Card flush>
                  <table className="w-full border-collapse text-[13px]" data-testid="traffic-daily">
                    <thead>
                      <tr className="text-[var(--label-secondary)]">
                        <th scope="col" className="px-[var(--card-p)] py-2 text-start font-medium">
                          {t("columns.day")}
                        </th>
                        <th scope="col" className="w-[40%] px-2 py-2 text-start font-medium">
                          {t("columns.visits")}
                        </th>
                        <th scope="col" className="px-2 py-2 text-end font-medium">
                          {t("columns.orders")}
                        </th>
                        <th scope="col" className="px-[var(--card-p)] py-2 text-end font-medium">
                          {t("columns.revenue")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.day} className="border-t border-[var(--separator-weak)]">
                          <th
                            scope="row"
                            className="whitespace-nowrap px-[var(--card-p)] py-2 text-start font-normal text-[var(--label)]"
                          >
                            {formatDate(`${row.day}T00:00:00.000Z`, locale)}
                          </th>
                          <td className="px-2 py-2">
                            {/* The bar IS the chart: visits relative to the busiest day shown. */}
                            <span className="flex items-center gap-2">
                              <span className="w-8 shrink-0 text-end tabular-nums text-[var(--label)]">
                                {counts.format(row.visits)}
                              </span>
                              <span aria-hidden="true" className="h-2 flex-1 rounded-full bg-[var(--fill-tertiary)]">
                                <span
                                  className="block h-2 rounded-full bg-[var(--accent)]"
                                  style={{ width: peak === 0 ? "0%" : `${Math.round((row.visits / peak) * 100)}%` }}
                                />
                              </span>
                            </span>
                          </td>
                          <td className="px-2 py-2 text-end tabular-nums text-[var(--label)]">
                            {counts.format(row.orders)}
                          </td>
                          <td className="whitespace-nowrap px-[var(--card-p)] py-2 text-end tabular-nums text-[var(--label)]">
                            <AggregateMoney amountMinor={row.revenue} currency={REPORTING_CURRENCY} locale={locale} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>
              );
            })()}
          </section>

          <Card title={t("utmTitle")}>
            <p className="m-0 text-[13px] leading-5 text-[var(--label-secondary)]">{t("utmBody")}</p>
            <ul className="mt-3 grid gap-2 text-[13px]" data-testid="utm-examples">
              {(["instagram", "tiktok", "facebook", "telegram", "ads"] as const).map((key) => (
                <li key={key} className="grid gap-0.5">
                  <span className="font-medium text-[var(--label)]">{t(`utmExamples.${key}.label`)}</span>
                  <code className="break-all rounded-[var(--r-control)] bg-[var(--fill-tertiary)] px-2 py-1 text-[12px] text-[var(--label)]">
                    {t(`utmExamples.${key}.value`)}
                  </code>
                </li>
              ))}
            </ul>
            <p className="mt-3 mb-0 text-[12px] leading-4 text-[var(--label-secondary)]">{t("utmNote")}</p>
          </Card>
        </div>
      )}
    </PageTemplate>
  );
}
