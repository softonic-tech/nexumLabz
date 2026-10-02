import { getLocale, getTranslations } from "next-intl/server";
import { AccountErrorPanel } from "@/components/account/account-error-panel";
import { PageTemplate } from "@/components/shell/page-template";
import { Card } from "@/components/ui/card";
import { MetricTile } from "@/components/ui/metric-tile";
import { AggregateMoney } from "@/components/ui/money";
import { createServerApiClient } from "@/lib/api/client";
import { getPartnerStats } from "@/lib/partner/partner-api";
import { DEFAULT_CURRENCY } from "@/lib/admin/schemas";
import { asLocale } from "@/lib/admin/inventory-display";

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
  const client = await createServerApiClient();
  const stats = await getPartnerStats(client);

  if (!stats.ok) {
    return <AccountErrorPanel title={t("title")} error={stats.error} />;
  }

  return (
    <PageTemplate title={t("title")} description={t("description")} width="reading">
      <div className="grid gap-4 sm:grid-cols-3">
        <MetricTile
          label={t("codeLabel")}
          value={{
            kind: "text",
            value:
              stats.data.discountCodes.length === 0
                ? t("noCode")
                : stats.data.discountCodes.join(", "),
          }}
        />
        <MetricTile
          label={t("usageLabel")}
          value={{ kind: "text", value: String(stats.data.redemptionCount) }}
        />
        <MetricTile
          label={t("salesLabel")}
          value={{
            kind: "money",
            amountMinor: stats.data.revenueMinor,
            currency: DEFAULT_CURRENCY,
            locale,
          }}
        />
      </div>
      <Card>
        <h2 className="m-0 mb-4 text-base font-semibold text-[var(--label)]">{t("ordersTitle")}</h2>
        {stats.data.sales.length === 0 ? (
          <p className="m-0 text-sm text-[var(--label-secondary)]">{t("noSales")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--separator-weak)] text-[var(--label-secondary)]">
                  <th className="py-2 pe-4 font-medium">{t("orderNumber")}</th>
                  <th className="py-2 pe-4 font-medium">{t("codeLabel")}</th>
                  <th className="py-2 pe-4 text-right font-medium">{t("salesLabel")}</th>
                  <th className="py-2 text-right font-medium">{t("dateLabel")}</th>
                </tr>
              </thead>
              <tbody>
                {stats.data.sales.map((sale) => (
                  <tr key={`${sale.orderNumber}-${sale.discountCode}`} className="border-b border-[var(--separator-weak)] last:border-0">
                    <td className="py-3 pe-4 font-mono text-[var(--label)]">{sale.orderNumber}</td>
                    <td className="py-3 pe-4 font-mono text-[var(--label)]">{sale.discountCode}</td>
                    <td className="py-3 pe-4 text-right"><AggregateMoney amountMinor={sale.revenueMinor} currency={DEFAULT_CURRENCY} locale={locale} /></td>
                    <td className="py-3 text-right text-[var(--label-secondary)]">
                      {new Intl.DateTimeFormat(locale === "es" ? "es-ES" : "en-IE", { dateStyle: "medium" }).format(new Date(sale.placedAt))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card>
        <p className="m-0 text-[13px] text-[var(--label-secondary)]">{t("explainer")}</p>
      </Card>
    </PageTemplate>
  );
}
