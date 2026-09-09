import type { CurrencyCode, Locale } from "@nexum/contracts";
import { formatMoney, toMinor } from "@nexum/money";
import { Link } from "@/i18n/navigation";
import { createServerApiClient } from "@/lib/api/client";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import {
  getLowStock,
  getMetricsOverview,
  getRecentOrders,
  getTopProducts,
} from "@/lib/admin/api";
import {
  EmptyState,
  ErrorState,
  PageHeader,
  TableShell,
  Td,
  Th,
} from "@/components/admin/primitives";

/**
 * The admin overview.
 *
 * Every figure is an INTEGER minor-unit aggregate computed server-side by the
 * API (which casts `::bigint` before every SUM — a 32-bit accumulator raises at
 * roughly €21.5M of cumulative gross). Nothing on this page does money
 * arithmetic; it formats what it is given, through @nexum/money, in the active
 * locale. A dashboard that re-derives a total is a dashboard that will one day
 * disagree with the bank.
 *
 * The four panels load CONCURRENTLY and fail INDEPENDENTLY: a broken low-stock
 * query must not blank out revenue. `Promise.allSettled`, not `Promise.all`.
 */
export default async function AdminOverviewPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = asLocale(rawLocale);
  const currency = "EUR" as CurrencyCode;

  const http = createAdminHttp(await createServerApiClient());

  const [overview, topProducts, lowStock, recentOrders] = await Promise.allSettled([
    getMetricsOverview(http, { currency }),
    getTopProducts(http, { currency, limit: 5 }),
    getLowStock(http, 5),
    getRecentOrders(http, 5),
  ]);

  return (
    <>
      <PageHeader
        title="Overview"
        description="Revenue and operations for the last 30 days."
      />

      {overview.status === "rejected" ? (
        <ErrorState
          title="Revenue could not be loaded"
          message={messageOf(overview.reason)}
        />
      ) : (
        <section className="mb-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Metric
            label="Net revenue"
            value={formatMoney(
              toMinor(overview.value.revenue.netTotal),
              currency,
              locale,
            )}
            hint="Gross minus refunds — the figure that matches the bank."
          />
          <Metric
            label="Gross revenue"
            value={formatMoney(
              toMinor(overview.value.revenue.grossTotal),
              currency,
              locale,
            )}
          />
          <Metric
            label="Orders"
            value={String(overview.value.revenue.orderCount)}
            hint="Captured payments only; pending checkouts are not revenue."
          />
          <Metric
            label="Average order"
            value={formatMoney(
              toMinor(overview.value.revenue.averageOrderValue),
              currency,
              locale,
            )}
          />
        </section>
      )}

      {overview.status === "fulfilled" && overview.value.ordersByStatus.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Orders by status
          </h2>
          <div className="flex flex-wrap gap-3">
            {overview.value.ordersByStatus.map((entry) => (
              <div
                key={entry.status}
                className="rounded-lg border border-zinc-200 px-3 py-2 text-sm"
              >
                <span className="text-zinc-600">{entry.status}</span>{" "}
                <span className="font-mono font-medium">{entry.count}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="mb-10">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
          Best sellers
        </h2>
        {topProducts.status === "rejected" ? (
          <ErrorState
            title="Best sellers unavailable"
            message={messageOf(topProducts.reason)}
          />
        ) : topProducts.value.length === 0 ? (
          <EmptyState title="No sales in this window yet." />
        ) : (
          <TableShell>
            <thead>
              <tr>
                <Th>Product</Th>
                <Th>SKU</Th>
                <Th>Units</Th>
                <Th>Revenue</Th>
              </tr>
            </thead>
            <tbody>
              {topProducts.value.map((product) => (
                <tr key={product.sku}>
                  <Td>{product.productName}</Td>
                  <Td>
                    <span className="font-mono text-xs">{product.sku}</span>
                  </Td>
                  <Td numeric>{product.unitsSold}</Td>
                  <Td numeric>
                    {formatMoney(toMinor(product.revenueGross), currency, locale)}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </section>

      <section className="mb-10">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
          Low stock
        </h2>
        {lowStock.status === "rejected" ? (
          <ErrorState
            title="Stock levels unavailable"
            message={messageOf(lowStock.reason)}
          />
        ) : lowStock.value.length === 0 ? (
          <EmptyState title="Nothing is below its reorder threshold." />
        ) : (
          <TableShell>
            <thead>
              <tr>
                <Th>SKU</Th>
                <Th>Available</Th>
                <Th>On hand</Th>
                <Th>Reserved</Th>
                <Th>Threshold</Th>
              </tr>
            </thead>
            <tbody>
              {lowStock.value.map((variant) => (
                <tr key={variant.variantId}>
                  <Td>
                    <span className="font-mono text-xs">{variant.sku}</span>
                  </Td>
                  {/* `available` (onHand - reserved) is the only number that
                      means anything here: on-hand stock already inside someone
                      else's in-flight checkout is not available to sell. */}
                  <Td numeric>{variant.available}</Td>
                  <Td numeric>{variant.onHand}</Td>
                  <Td numeric>{variant.reserved}</Td>
                  <Td numeric>{variant.lowStockThreshold}</Td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
          Recent orders
        </h2>
        {recentOrders.status === "rejected" ? (
          <ErrorState
            title="Recent orders unavailable"
            message={messageOf(recentOrders.reason)}
          />
        ) : recentOrders.value.length === 0 ? (
          <EmptyState title="No orders yet." />
        ) : (
          <TableShell>
            <thead>
              <tr>
                <Th>Order</Th>
                <Th>Status</Th>
                <Th>Placed</Th>
                <Th>Total</Th>
              </tr>
            </thead>
            <tbody>
              {recentOrders.value.map((order) => (
                <tr key={order.orderNumber}>
                  <Td>
                    <Link
                      href={`/admin/orders/${order.orderNumber}`}
                      className="font-mono text-xs underline"
                    >
                      {order.orderNumber}
                    </Link>
                  </Td>
                  <Td>{order.status}</Td>
                  <Td>{order.placedAt.slice(0, 10)}</Td>
                  <Td numeric>
                    {formatMoney(toMinor(order.grandTotal), asCurrency(order.currency), locale)}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </section>
    </>
  );
}

function Metric({
  label,
  value,
  hint,
}: {
  readonly label: string;
  readonly value: string;
  readonly hint?: string;
}) {
  return (
    <div className="rounded-lg border border-zinc-200 p-4">
      <p className="text-xs uppercase tracking-wide text-zinc-500">{label}</p>
      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">{value}</p>
      {hint !== undefined && <p className="mt-1 text-xs text-zinc-500">{hint}</p>}
    </div>
  );
}

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : "The request failed.";
}

/** Narrowed, not cast: the segment is whatever is in the URL. */
function asLocale(value: string): Locale {
  return value === "en" ? "en" : "es";
}

function asCurrency(value: string): CurrencyCode {
  return value as CurrencyCode;
}
