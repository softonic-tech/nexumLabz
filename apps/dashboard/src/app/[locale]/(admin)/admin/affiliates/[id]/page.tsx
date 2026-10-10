import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { AdminErrorState } from "@/components/admin/admin-error-state";
import { AffiliateEditor } from "@/components/admin/affiliate-editor";
import { PartnerLoginPanel } from "@/components/admin/partner-login-panel";
import { PartnerLinksManager } from "@/components/admin/partner-links-manager";
import { PageTemplate } from "@/components/shell/page-template";
import { Badge } from "@/components/ui/badge";
import { buttonClassName } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MetricTile } from "@/components/ui/metric-tile";
import { AggregateMoney } from "@/components/ui/money";
import { Notice } from "@/components/ui/notice";
import { Link } from "@/i18n/navigation";
import { getAffiliate, listAffiliateLinks } from "@/lib/admin/api";
import { formatCommissionRate } from "@/lib/admin/commission";
import { formatDate } from "@/lib/admin/discount-display";
import { AdminApiError } from "@/lib/admin/http";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import { asLocale } from "@/lib/admin/inventory-display";
import { DEFAULT_CURRENCY } from "@/lib/admin/schemas";
import { createServerApiClient } from "@/lib/api/client";

/**
 * Edit one affiliate, and see their derived stats.
 *
 * THE 404 BRANCH KEYS ON THE ERROR CODE, not the HTTP status — same reasoning
 * `admin/discounts/[id]/page.tsx` gives for its own identical branch.
 *
 * COUPON ASSIGNMENT IS NOT HERE. It happens on the DISCOUNT's own edit
 * screen (`discount-form.tsx`'s affiliate picker), which calls the existing
 * `PATCH /admin/discounts/:id` widened with `affiliateId` — see
 * `AdminAffiliatesController`'s doc comment for why that route, and not one
 * here, owns the assignment. `discountCodes` below is a READ-ONLY list of
 * whichever coupons currently point at this affiliate.
 */
export default async function EditAffiliatePage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale: rawLocale, id } = await params;
  const locale = asLocale(rawLocale);
  const t = await getTranslations("admin.affiliates");

  const http = createAdminHttp(await createServerApiClient());

  let affiliate: Awaited<ReturnType<typeof getAffiliate>>;
  try {
    affiliate = await getAffiliate(http, id);
  } catch (cause) {
    if (cause instanceof AdminApiError && cause.code === "NOT_FOUND") {
      notFound();
    }
    return (
      <PageTemplate title={t("title")} width="admin">
        <AdminErrorState cause={cause} title={t("detailErrorTitle")} />
      </PageTemplate>
    );
  }

  const archived = affiliate.deletedAt !== null;

  // A links-fetch failure degrades to an empty list with a notice rather than
  // taking down the whole page — this is a secondary panel, not the resource
  // the route is named after.
  let links: Awaited<ReturnType<typeof listAffiliateLinks>> = [];
  let linksLoadFailed = false;
  try {
    links = await listAffiliateLinks(http, id);
  } catch {
    linksLoadFailed = true;
  }

  return (
    <PageTemplate
      title={affiliate.name}
      description={t("editDescription")}
      width="admin"
      titleAdornment={
        archived ? (
          <Badge tone="neutral" density="compact" label={t("state.ARCHIVED")} />
        ) : (
          <Badge tone="success" density="compact" label={t("state.ACTIVE")} />
        )
      }
      actions={
        <Link href="/admin/affiliates" className={buttonClassName({ variant: "standard" })}>
          {t("back")}
        </Link>
      }
    >
      <div className="grid gap-4">
        {!archived ? null : <Notice tone="warning">{t("archivedNotice")}</Notice>}

        {/* Stats, shown before the form: what this affiliate has actually
            earned is the first thing an operator opening it wants to know,
            and it is entirely read-only. */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <MetricTile
            label={t("stats.redemptions")}
            value={{ kind: "text", value: String(affiliate.redemptionCount) }}
          />
          <MetricTile
            label={t("stats.revenue")}
            value={{
              kind: "money",
              amountMinor: affiliate.revenueMinor,
              currency: DEFAULT_CURRENCY,
              locale,
            }}
          />
          <MetricTile
            label={t("stats.commission", { rate: formatCommissionRate(affiliate.commissionBps, locale) })}
            value={{
              kind: "money",
              amountMinor: affiliate.commissionMinor,
              currency: DEFAULT_CURRENCY,
              locale,
            }}
          />
          <MetricTile
            label={t("stats.coupons")}
            value={{
              kind: "text",
              value:
                affiliate.discountCodes.length === 0
                  ? t("noCoupons")
                  : affiliate.discountCodes.join(", "),
            }}
          />
          <MetricTile
            label={t("stats.created")}
            value={{ kind: "text", value: formatDate(affiliate.createdAt, locale) }}
          />
        </div>

        <Card>
          <h2 className="m-0 mb-4 text-base font-semibold text-[var(--label)]">{t("sales.title")}</h2>
          {(affiliate.sales ?? []).length === 0 ? (
            <p className="m-0 text-sm text-[var(--label-secondary)]">{t("sales.empty")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--separator-weak)] text-[var(--label-secondary)]">
                    <th className="py-2 pe-4 font-medium">{t("sales.orderNumber")}</th>
                    <th className="py-2 pe-4 font-medium">{t("sales.code")}</th>
                    <th className="py-2 pe-4 text-right font-medium">{t("sales.amount")}</th>
                    <th className="py-2 pe-4 text-right font-medium">{t("sales.commission")}</th>
                    <th className="py-2 text-right font-medium">{t("sales.date")}</th>
                  </tr>
                </thead>
                <tbody>
                  {affiliate.sales?.map((sale) => (
                    <tr key={`${sale.orderNumber}-${sale.discountCode}`} className="border-b border-[var(--separator-weak)] last:border-0">
                      <td className="py-3 pe-4 font-mono text-[var(--label)]">{sale.orderNumber}</td>
                      <td className="py-3 pe-4 font-mono text-[var(--label)]">{sale.discountCode}</td>
                      <td className="py-3 pe-4 text-right">
                        <AggregateMoney amountMinor={sale.revenueMinor} currency={DEFAULT_CURRENCY} locale={locale} />
                      </td>
                      <td className="py-3 pe-4 text-right">
                        <AggregateMoney amountMinor={sale.commissionMinor} currency={DEFAULT_CURRENCY} locale={locale} />
                      </td>
                      <td className="py-3 text-right text-[var(--label-secondary)]">
                        {formatDate(sale.placedAt, locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <AffiliateEditor affiliate={affiliate} />
        </Card>

        <Card>
          <PartnerLoginPanel
            affiliateId={affiliate.id}
            hasLogin={affiliate.hasLogin}
            email={affiliate.email}
          />
        </Card>

        <Card>
          {linksLoadFailed && <Notice tone="danger">{t("partnerLinks.loadFailed")}</Notice>}
          <PartnerLinksManager affiliateId={affiliate.id} initial={links} />
        </Card>
      </div>
    </PageTemplate>
  );
}

export const dynamic = "force-dynamic";
