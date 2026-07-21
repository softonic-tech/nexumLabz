"use client";

import { useLocale, useTranslations } from "next-intl";
import type { Address, Customer, OrderSummary } from "@nexum/contracts";
import { Link } from "@/i18n/navigation";
import { AddressBlock } from "./order-detail";
import { OrderStatusBadge } from "./status-badge";
import { EmptyState } from "./states";
import { asLocale, formatAmount, formatDate, fullName } from "./format";

/**
 * The account landing page.
 *
 * A summary, not a second orders page: the three or four most recent orders,
 * the default address, and a route to everything else. Duplicating the full
 * history here would mean two components to keep in step and two places to fix
 * a pagination bug.
 */

export interface AccountOverviewProps {
  readonly customer: Customer;
  /** Newest first, already truncated by the caller. */
  readonly recentOrders: readonly OrderSummary[];
  readonly defaultAddress: Address | null;
}

export function AccountOverview({
  customer,
  recentOrders,
  defaultAddress,
}: AccountOverviewProps) {
  const t = useTranslations("account.overview");
  const tOrders = useTranslations("account.orders");
  const locale = asLocale(useLocale());

  const name = fullName(customer.firstName, customer.lastName);

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-xl font-semibold text-ink">
          {/* A customer who never filled in a name gets a plain greeting rather
              than "Hello, null" or an awkward fallback to their email address. */}
          {name === null ? t("greetingFallback") : t("greeting", { name })}
        </h1>

        {customer.emailVerifiedAt === null ? (
          <p
            role="status"
            className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900"
          >
            {t("emailUnverified")}
          </p>
        ) : null}
      </header>

      <section aria-labelledby="recent-orders-heading">
        <div className="mb-3 flex items-baseline justify-between gap-4">
          <h2
            id="recent-orders-heading"
            className="text-base font-semibold text-ink"
          >
            {t("recentOrders")}
          </h2>
          {recentOrders.length === 0 ? null : (
            <Link
              href="/orders"
              className="text-sm text-accent-ink underline-offset-2 hover:underline"
            >
              {t("viewAllOrders")}
            </Link>
          )}
        </div>

        {recentOrders.length === 0 ? (
          <EmptyState title={t("noOrdersTitle")} body={t("noOrdersBody")} />
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {recentOrders.map((order) => (
              <li key={order.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
                <Link
                  href={`/orders/${order.orderNumber}`}
                  aria-label={tOrders("viewDetail", { orderNumber: order.orderNumber })}
                  className="font-mono text-sm font-medium text-accent-ink underline-offset-2 hover:underline"
                >
                  {order.orderNumber}
                </Link>
                <time dateTime={order.placedAt} className="text-sm text-muted">
                  {formatDate(order.placedAt, locale)}
                </time>
                <OrderStatusBadge status={order.status} />
                <span className="ml-auto text-sm font-medium tabular-nums text-ink">
                  {formatAmount(order.grandTotal, order.currency, locale)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="default-address-heading">
        <h2
          id="default-address-heading"
          className="mb-3 text-base font-semibold text-ink"
        >
          {t("defaultAddress")}
        </h2>
        {defaultAddress === null ? (
          <p className="text-sm text-muted">{t("noDefaultAddress")}</p>
        ) : (
          <div className="rounded-lg border border-line p-4">
            <AddressBlock address={defaultAddress} />
          </div>
        )}
      </section>

      <nav aria-label={t("title")} className="flex flex-wrap gap-3">
        <QuickLink href="/profile" label={t("manageProfile")} />
        <QuickLink href="/addresses" label={t("manageAddresses")} />
        <QuickLink href="/security" label={t("manageSecurity")} />
      </nav>
    </div>
  );
}

function QuickLink({ href, label }: { readonly href: string; readonly label: string }) {
  return (
    <Link
      href={href}
      className="rounded-md border border-line px-4 py-2 text-sm font-medium text-ink2 hover:bg-surface"
    >
      {label}
    </Link>
  );
}
