import { getLocale, getTranslations } from "next-intl/server";
import { AccountErrorPanel } from "@/components/account/account-error-panel";
import { PageTemplate } from "@/components/shell/page-template";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icon";
import { AggregateMoney } from "@/components/ui/money";
import { createServerApiClient } from "@/lib/api/client";
import { getPartnerStats } from "@/lib/partner/partner-api";
import { DEFAULT_CURRENCY } from "@/lib/admin/schemas";
import { asLocale } from "@/lib/admin/inventory-display";
import { intlLocale as toIntlLocale } from "@/lib/admin/discount-display";
import { formatCommissionRate } from "@/lib/admin/commission";

/** Per-partner and mutable; never statically cached. */
export const dynamic = "force-dynamic";

/**
 * The partner's ONE page: their discount code(s), aggregate results, and the
 * orders attributed to those codes. See `(partner)/layout.tsx`'s own doc comment
 * for why there is no nav rail to put a second page behind.
 *
 * `getPartnerStats` calls `GET /partner/me`, which derives the affiliate row
 * from the caller's own session server-side — this page never holds, reads
 * or could tamper with an affiliate id.
 */
export default async function PartnerPage() {
  const t = await getTranslations("partner");
  const locale = asLocale(await getLocale());
  const intlLocale = toIntlLocale(locale);
  const client = await createServerApiClient();
  const stats = await getPartnerStats(client);

  if (!stats.ok) {
    return <AccountErrorPanel title={t("title")} error={stats.error} />;
  }

  return (
    <PageTemplate
      title={t("title")}
      description={t("description")}
      width="table"
      className="gap-6 py-6 sm:py-8"
    >
      <div className="grid gap-4">
        <section
          aria-label={t("overviewTitle")}
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
        >
          <article className="min-w-0 rounded-[var(--r-card)] border border-[var(--separator-weak)] bg-[var(--bg-grouped-secondary)] p-5 shadow-[var(--e-0)] sm:col-span-2 xl:col-span-1">
            <div className="mb-5 flex items-center justify-between gap-3">
              <h2 className="m-0 text-[13px] font-semibold text-[var(--label-secondary)]">
                {t("codeLabel")}
              </h2>
              <span className="grid size-9 place-items-center rounded-[var(--r-control)] bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                <Icon name="tag" size={18} />
              </span>
            </div>
            {stats.data.discountCodes.length === 0 ? (
              <p className="m-0 max-w-sm text-lg font-semibold leading-6 tracking-[-0.2px] text-[var(--label)]">
                {t("noCode")}
              </p>
            ) : (
              <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label={t("codeLabel")}>
                {stats.data.discountCodes.map((code) => (
                  <li
                    key={code}
                    className="rounded-[var(--r-control)] border border-[var(--separator-weak)] bg-[var(--bg-base)] px-3 py-2 font-mono text-sm font-semibold tracking-wide text-[var(--label)]"
                  >
                    {code}
                  </li>
                ))}
              </ul>
            )}
            <p className="mb-0 mt-4 text-[13px] leading-5 text-[var(--label-secondary)]">
              {t("codeHint")}
            </p>
          </article>

          <article className="min-w-0 rounded-[var(--r-card)] border border-[var(--separator-weak)] bg-[var(--bg-grouped-secondary)] p-5 shadow-[var(--e-0)]">
            <div className="mb-5 flex items-center justify-between gap-3">
              <h2 className="m-0 text-[13px] font-semibold text-[var(--label-secondary)]">
                {t("usageLabel")}
              </h2>
              <span className="grid size-9 place-items-center rounded-[var(--r-control)] bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                <Icon name="users" size={18} />
              </span>
            </div>
            <p className="m-0 text-[34px] font-semibold leading-none tracking-[-1px] tabular-nums text-[var(--label)]">
              {new Intl.NumberFormat(intlLocale).format(
                stats.data.redemptionCount,
              )}
            </p>
            <p className="mb-0 mt-3 text-[13px] leading-5 text-[var(--label-secondary)]">
              {t("usageHint")}
            </p>
          </article>

          <article className="min-w-0 rounded-[var(--r-card)] border border-[var(--separator-weak)] bg-[var(--bg-grouped-secondary)] p-5 shadow-[var(--e-0)]">
            <div className="mb-5 flex items-center justify-between gap-3">
              <h2 className="m-0 text-[13px] font-semibold text-[var(--label-secondary)]">
                {t("commissionLabel")}
              </h2>
              <span className="grid size-9 place-items-center rounded-[var(--r-control)] bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                <Icon name="chart-line" size={18} />
              </span>
            </div>
            <p className="m-0 text-[30px] font-semibold leading-none tracking-[-0.8px] text-[var(--label)]">
              <AggregateMoney
                amountMinor={stats.data.commissionMinor}
                currency={DEFAULT_CURRENCY}
                locale={locale}
              />
            </p>
            <p className="mb-0 mt-3 text-[13px] leading-5 text-[var(--label-secondary)]">
              {t("commissionHint", {
                rate: formatCommissionRate(stats.data.commissionBps, locale),
              })}
            </p>
          </article>
        </section>

        <Card title={t("ordersTitle")} className="overflow-hidden">
          {stats.data.sales.length === 0 ? (
            <div className="flex min-h-48 flex-col items-center justify-center rounded-[var(--r-control)] bg-[var(--bg-grouped)] px-5 py-8 text-center">
              <span className="mb-3 grid size-11 place-items-center rounded-full bg-[var(--bg-grouped-secondary)] text-[var(--label-secondary)] shadow-[var(--e-0)]">
                <Icon name="shopping-bag" size={20} />
              </span>
              <p className="m-0 max-w-md text-sm font-medium leading-5 text-[var(--label)]">
                {t("noSales")}
              </p>
              <p className="mb-0 mt-1 max-w-md text-[13px] leading-5 text-[var(--label-secondary)]">
                {t("ordersEmptyHint")}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--separator-weak)] text-[var(--label-secondary)]">
                    <th className="py-2 pe-4 font-medium">{t("orderNumber")}</th>
                    <th className="py-2 pe-4 font-medium">{t("codeLabel")}</th>
                    <th className="py-2 pe-4 text-right font-medium">{t("commissionLabel")}</th>
                    <th className="py-2 text-right font-medium">{t("dateLabel")}</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.data.sales.map((sale) => (
                    <tr
                      key={`${sale.orderNumber}-${sale.discountCode}`}
                      className="border-b border-[var(--separator-weak)] last:border-0"
                    >
                      <td className="py-3 pe-4 font-mono text-[var(--label)]">
                        {sale.orderNumber}
                      </td>
                      <td className="py-3 pe-4 font-mono text-[var(--label)]">
                        {sale.discountCode}
                      </td>
                      <td className="py-3 pe-4 text-right">
                        <AggregateMoney
                          amountMinor={sale.commissionMinor}
                          currency={DEFAULT_CURRENCY}
                          locale={locale}
                        />
                      </td>
                      <td className="py-3 text-right text-[var(--label-secondary)]">
                        {new Intl.DateTimeFormat(intlLocale, {
                          dateStyle: "medium",
                        }).format(new Date(sale.placedAt))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <aside
          className="flex items-start gap-3 rounded-[var(--r-card)] border border-[var(--separator-weak)] bg-[var(--bg-grouped-secondary)] px-4 py-3.5"
          aria-label={t("attributionTitle")}
        >
          <Icon name="info" size={17} className="mt-0.5 text-[var(--accent-ink)]" />
          <div>
            <h2 className="m-0 text-[13px] font-semibold text-[var(--label)]">
              {t("attributionTitle")}
            </h2>
            <p className="mb-0 mt-1 text-[13px] leading-5 text-[var(--label-secondary)]">
              {t("explainer")}
            </p>
          </div>
        </aside>
      </div>
    </PageTemplate>
  );
}
