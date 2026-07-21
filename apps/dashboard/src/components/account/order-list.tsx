"use client";

import { useCallback, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { OrderSummary, Paginated } from "@nexum/contracts";
import type { ApiError, ApiResult } from "@/lib/api/errors";
import { Link } from "@/i18n/navigation";
import { EmptyState, ErrorState, LoadingRows } from "./states";
import { OrderStatusBadge } from "./status-badge";
import { asLocale, formatAmount, formatDate } from "./format";

/**
 * Paginated purchase history.
 *
 * WHY "LOAD MORE" AND NOT NUMBERED PAGES: the API is cursor-paginated by design
 * (see `paginationQuerySchema` — OFFSET double-counts or skips rows when a
 * write lands between page fetches, which for an order list means an order
 * visibly vanishing). A cursor cannot address "page 4" directly, so numbered
 * pagination is not merely unimplemented here, it is unrepresentable.
 * Append-on-demand is the honest UI for the data model underneath.
 *
 * The component owns only the accumulated list and the state of the NEXT fetch.
 * It does not fetch: `onLoadMore` is injected, so the page wires it to the typed
 * account API and the test wires it to a fake. Fetch high, render pure.
 */

export interface OrderListProps {
  /** Server-rendered first page, so the list is never empty-then-populated on mount. */
  readonly initialPage: Paginated<OrderSummary>;
  readonly onLoadMore: (cursor: string) => Promise<ApiResult<Paginated<OrderSummary>>>;
  /** Rendered inside the empty state, e.g. a link to the storefront catalogue. */
  readonly emptyAction?: ReactNode;
}

export function OrderList({ initialPage, onLoadMore, emptyAction }: OrderListProps) {
  const t = useTranslations("account.orders");
  const locale = asLocale(useLocale());

  const [orders, setOrders] = useState<readonly OrderSummary[]>(initialPage.items);
  const [nextCursor, setNextCursor] = useState<string | null>(initialPage.nextCursor);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const loadMore = useCallback(async () => {
    if (nextCursor === null || isLoading) {
      return;
    }

    setIsLoading(true);
    setError(null);

    const result = await onLoadMore(nextCursor);

    if (result.ok) {
      // Append rather than replace: this is an infinite list, and the cursor
      // guarantees the new page starts exactly where the last one ended.
      setOrders((current) => [...current, ...result.data.items]);
      setNextCursor(result.data.nextCursor);
    } else {
      // The already-loaded orders stay on screen. Blanking the list on a
      // pagination failure would throw away data the customer can still read.
      setError(result.error);
    }

    setIsLoading(false);
  }, [isLoading, nextCursor, onLoadMore]);

  if (orders.length === 0) {
    return (
      <EmptyState
        title={t("emptyTitle")}
        body={t("emptyBody")}
        {...(emptyAction === undefined ? {} : { action: emptyAction })}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
          <caption className="sr-only">{t("title")}</caption>
          <thead>
            <tr className="border-b border-line text-xs uppercase tracking-wide text-muted2">
              <th scope="col" className="py-2.5 pr-4 font-medium">
                {t("colOrder")}
              </th>
              <th scope="col" className="py-2.5 pr-4 font-medium">
                {t("colDate")}
              </th>
              <th scope="col" className="py-2.5 pr-4 font-medium">
                {t("colStatus")}
              </th>
              <th scope="col" className="py-2.5 pr-4 font-medium">
                {t("colItems")}
              </th>
              <th scope="col" className="py-2.5 text-right font-medium">
                {t("colTotal")}
              </th>
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => (
              <tr
                key={order.id}
                className="border-b border-line last:border-0 hover:bg-surface"
              >
                <td className="py-3 pr-4">
                  <Link
                    href={`/orders/${order.orderNumber}`}
                    aria-label={t("viewDetail", { orderNumber: order.orderNumber })}
                    className="font-mono text-sm font-medium text-accent-ink underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {order.orderNumber}
                  </Link>
                </td>
                <td className="py-3 pr-4 text-ink2">
                  <time dateTime={order.placedAt}>
                    {formatDate(order.placedAt, locale)}
                  </time>
                </td>
                <td className="py-3 pr-4">
                  <OrderStatusBadge status={order.status} />
                </td>
                <td className="py-3 pr-4 text-ink2">
                  {t("itemCount", { count: order.itemCount })}
                </td>
                <td className="py-3 text-right font-medium tabular-nums text-ink">
                  {formatAmount(order.grandTotal, order.currency, locale)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {isLoading ? <LoadingRows rows={2} label={t("loadingMore")} /> : null}

      {error === null ? null : (
        <ErrorState error={error} onRetry={() => void loadMore()} />
      )}

      {nextCursor === null || isLoading ? null : (
        <button
          type="button"
          onClick={() => void loadMore()}
          className="w-full rounded-lg border border-line px-4 py-2.5 text-sm font-medium text-ink2 hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {t("loadMore")}
        </button>
      )}
    </div>
  );
}
