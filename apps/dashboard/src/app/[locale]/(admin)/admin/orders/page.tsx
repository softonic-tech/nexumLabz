import type { CurrencyCode, Locale, OrderStatus } from "@nexum/contracts";
import { orderStatusSchema } from "@nexum/contracts";
import { formatMoney } from "@nexum/money";
import { Link } from "@/i18n/navigation";
import { createServerApiClient } from "@/lib/api/client";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import { listOrders } from "@/lib/admin/api";
import { ORDER_STATUS_TONE } from "@/lib/admin/order-status";
import {
  Badge,
  EmptyState,
  ErrorState,
  PageHeader,
  TableShell,
  Td,
  Th,
} from "@/components/admin/primitives";

/**
 * The operator order list.
 *
 * Filterable by status, customer email and order number, because those are the
 * three things a support conversation actually starts from. Email is a FILTER
 * rather than a lookup key: staff search by it far more often than by order
 * number, and forcing them through a UUID is what drives people to query the
 * database directly.
 */
export default async function AdminOrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale } = await params;
  const query = await searchParams;
  const locale = asLocale(rawLocale);

  const status = asOrderStatus(single(query["status"]));
  const email = single(query["email"]);
  const orderNumber = single(query["orderNumber"]);
  const cursor = single(query["cursor"]);

  const http = createAdminHttp(await createServerApiClient());

  let page: Awaited<ReturnType<typeof listOrders>>;
  try {
    page = await listOrders(http, {
      ...(status === undefined ? {} : { status }),
      ...(email === undefined ? {} : { email }),
      ...(orderNumber === undefined ? {} : { orderNumber }),
      ...(cursor === undefined ? {} : { cursor }),
      limit: 25,
    });
  } catch (cause) {
    return (
      <>
        <PageHeader title="Orders" />
        <ErrorState
          title="Orders could not be loaded"
          message={cause instanceof Error ? cause.message : "The request failed."}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader title="Orders" description="Every order, newest first." />

      <form method="get" className="mb-6 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="orderNumber" className="block text-xs font-medium text-zinc-600">
            Order number
          </label>
          <input
            id="orderNumber"
            name="orderNumber"
            defaultValue={orderNumber ?? ""}
            placeholder="NX-2026-000123"
            className="mt-1 rounded border border-zinc-300 px-2 py-1.5 font-mono text-sm"
          />
        </div>

        <div>
          <label htmlFor="email" className="block text-xs font-medium text-zinc-600">
            Customer email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            defaultValue={email ?? ""}
            className="mt-1 rounded border border-zinc-300 px-2 py-1.5 text-sm"
          />
        </div>

        <div>
          <label htmlFor="status" className="block text-xs font-medium text-zinc-600">
            Status
          </label>
          <select
            id="status"
            name="status"
            defaultValue={status ?? ""}
            className="mt-1 rounded border border-zinc-300 px-2 py-1.5 text-sm"
          >
            <option value="">All</option>
            {orderStatusSchema.options.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </div>

        <button
          type="submit"
          className="rounded border border-zinc-300 px-3 py-1.5 text-sm"
        >
          Apply
        </button>
      </form>

      {page.items.length === 0 ? (
        <EmptyState
          title="No orders match these filters."
          description="Try clearing the status or email filter."
        />
      ) : (
        <TableShell>
          <thead>
            <tr>
              <Th>Order</Th>
              <Th>Status</Th>
              <Th>Items</Th>
              <Th>Placed</Th>
              <Th>Total</Th>
            </tr>
          </thead>
          <tbody>
            {page.items.map((order) => (
              <tr key={order.id}>
                <Td>
                  <Link
                    href={`/admin/orders/${order.orderNumber}`}
                    className="font-mono text-xs underline"
                  >
                    {order.orderNumber}
                  </Link>
                </Td>
                <Td>
                  <Badge tone={ORDER_STATUS_TONE[order.status]}>{order.status}</Badge>
                </Td>
                <Td numeric>{order.itemCount}</Td>
                <Td>{order.placedAt.slice(0, 10)}</Td>
                <Td numeric>
                  {formatMoney(order.grandTotal, asCurrency(order.currency), locale)}
                </Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}

      {page.hasMore && page.nextCursor !== null && (
        <div className="mt-4">
          <Link
            href={buildPageHref({ status, email, orderNumber, cursor: page.nextCursor })}
            className="rounded border border-zinc-300 px-3 py-1.5 text-sm"
          >
            Next page
          </Link>
        </div>
      )}
    </>
  );
}

function buildPageHref(state: {
  status: string | undefined;
  email: string | undefined;
  orderNumber: string | undefined;
  cursor: string;
}): string {
  const params = new URLSearchParams();
  if (state.status !== undefined) params.set("status", state.status);
  if (state.email !== undefined) params.set("email", state.email);
  if (state.orderNumber !== undefined) params.set("orderNumber", state.orderNumber);
  params.set("cursor", state.cursor);
  return `/admin/orders?${params.toString()}`;
}

function single(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value === undefined || value.length === 0 ? undefined : value;
}

/**
 * Narrowed through the CONTRACT's own enum rather than a hand-listed union, so
 * a status added to the platform appears in the filter automatically instead of
 * being silently dropped from the query.
 */
function asOrderStatus(value: string | undefined): OrderStatus | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = orderStatusSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

function asLocale(value: string): Locale {
  return value === "en" ? "en" : "es";
}

function asCurrency(value: string): CurrencyCode {
  return value as CurrencyCode;
}

export const dynamic = "force-dynamic";
