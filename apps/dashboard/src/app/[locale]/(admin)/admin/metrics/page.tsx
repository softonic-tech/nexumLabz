import { getTranslations } from "next-intl/server";
import { formatMoney } from "@nexum/money";
import { isMinor } from "@nexum/contracts";
import { Link } from "@/i18n/navigation";
import { createServerApiClient } from "@/lib/api/client";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import { getLowStock, getMetricsOverview, getRecentOrders, getTopProducts } from "@/lib/admin/api";
import { asLocale } from "@/lib/admin/inventory-display";
import { AdminErrorState } from "@/components/admin/admin-error-state";
import { Badge, PageHeader, TableShell, Td, Th } from "@/components/admin/primitives";

/**
 * The metrics dashboard.
 *
 * FOUR INDEPENDENT FETCHES, SETTLED SEPARATELY. Each panel answers a different
 * question and they fail for different reasons — a stalled low-stock query must
 * not blank the revenue figure an operator opened the page for. Only a failure of
 * the OVERVIEW is treated as a page failure, because everything else is
 * supplementary.
 */
export const dynamic = "force-dynamic";

export default async function AdminMetricsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = asLocale(rawLocale);
  const t = await getTranslations("admin.metrics");

  const http = createAdminHttp(await createServerApiClient());

  const [overview, topProducts, lowStock, recentOrders] = await Promise.allSettled([
    getMetricsOverview(http, {}),
    getTopProducts(http, { limit: 5 }),
    // These two take a bare limit, not a params object.
    getLowStock(http, 10),
    getRecentOrders(http, 10),
  ]);

  if (overview.status === "rejected") {
    // `PromiseRejectedResult.reason` is typed `any` by the standard library.
    // Widening it to `unknown` at the boundary is what keeps the rest of this
    // file honest — AdminErrorState narrows it itself.
    const cause: unknown = overview.reason;
    return (
      <>
        <PageHeader title={t("title")} />
        <AdminErrorState cause={cause} title={t("loadErrorTitle")} />
      </>
    );
  }

  const { revenue } = overview.value;
  const currency = revenue.currency;

  /** Money arrives as an integer minor amount; `isMinor` narrows rather than asserting. */
  const money = (amount: number): string =>
    isMinor(amount) ? formatMoney(amount, currency, locale) : String(amount);

  return (
    <>
      <PageHeader title={t("title")} description={t("windowDescription")} />

      <dl className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label={t("stats.net")} value={money(revenue.netTotal)} />
        <Stat label={t("stats.gross")} value={money(revenue.grossTotal)} />
        <Stat label={t("stats.refunded")} value={money(revenue.refundedTotal)} />
        <Stat label={t("stats.orders")} value={String(revenue.orderCount)} />
      </dl>

      <p className="mb-8 text-sm text-zinc-500">
        {t("average", { value: money(revenue.averageOrderValue) })}
      </p>

      {overview.value.ordersByStatus.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-sm font-medium">{t("byStatus")}</h2>
          <div className="flex flex-wrap gap-2">
            {overview.value.ordersByStatus.map((entry) => (
              <Badge key={entry.status} tone="neutral">
                {entry.status} · {entry.count}
              </Badge>
            ))}
          </div>
        </section>
      )}

      <Panel title={t("topProducts")} settled={topProducts} emptyLabel={t("noData")}>
        {(rows) => (
          <TableShell>
            <thead>
              <tr>
                <Th>{t("columns.sku")}</Th>
                <Th>{t("columns.product")}</Th>
                <Th>{t("columns.units")}</Th>
                <Th>{t("columns.revenue")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.sku}>
                  <Td>
                    <span className="font-mono text-xs">{row.sku}</span>
                  </Td>
                  <Td>{row.productName}</Td>
                  <Td>{row.unitsSold}</Td>
                  <Td>{money(row.revenueGross)}</Td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </Panel>

      <Panel title={t("lowStock")} settled={lowStock} emptyLabel={t("noLowStock")}>
        {(rows) => (
          <TableShell>
            <thead>
              <tr>
                <Th>{t("columns.sku")}</Th>
                <Th>{t("columns.available")}</Th>
                <Th>{t("columns.threshold")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.variantId}>
                  <Td>
                    <span className="font-mono text-xs">{row.sku}</span>
                  </Td>
                  <Td>{row.available}</Td>
                  <Td>{row.lowStockThreshold}</Td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </Panel>

      <Panel title={t("recentOrders")} settled={recentOrders} emptyLabel={t("noData")}>
        {(rows) => (
          <TableShell>
            <thead>
              <tr>
                <Th>{t("columns.order")}</Th>
                <Th>{t("columns.status")}</Th>
                <Th>{t("columns.total")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.orderNumber}>
                  <Td>
                    <Link
                      href={`/admin/orders/${row.orderNumber}`}
                      className="font-mono text-xs underline"
                    >
                      {row.orderNumber}
                    </Link>
                  </Td>
                  <Td>{row.status}</Td>
                  <Td>{money(row.grandTotal)}</Td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </Panel>

      <p className="mt-6 text-xs text-zinc-500">
        <Link href="/admin/inventory" className="underline">
          {t("inventoryLink")}
        </Link>
      </p>
    </>
  );
}

function Stat({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 p-4">
      <dt className="text-xs text-zinc-500">{label}</dt>
      <dd className="mt-1 font-mono text-xl">{value}</dd>
    </div>
  );
}

/**
 * Renders one supplementary panel, or a quiet note when its fetch failed.
 *
 * A failed panel is NOT an error state: the page is still useful without it, and
 * a red box per panel would drown the figures the operator came for.
 */
function Panel<T>({
  title,
  settled,
  emptyLabel,
  children,
}: {
  readonly title: string;
  readonly settled: PromiseSettledResult<readonly T[]>;
  readonly emptyLabel: string;
  readonly children: (rows: readonly T[]) => React.ReactNode;
}) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-sm font-medium">{title}</h2>
      {settled.status === "rejected" || settled.value.length === 0 ? (
        <p className="text-sm text-zinc-500">{emptyLabel}</p>
      ) : (
        children(settled.value)
      )}
    </section>
  );
}
