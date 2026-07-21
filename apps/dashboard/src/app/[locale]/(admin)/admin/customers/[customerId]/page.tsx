import { notFound } from "next/navigation";
import type { CurrencyCode, Locale } from "@nexum/contracts";
import { formatMoney, toMinor } from "@nexum/money";
import { Link } from "@/i18n/navigation";
import { createServerApiClient } from "@/lib/api/client";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import { getCustomer, listOrders } from "@/lib/admin/api";
import { AdminApiError } from "@/lib/admin/http";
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
 * One customer, with their order history.
 *
 * The orders are fetched by EMAIL rather than by customer id, because that is
 * the filter the admin order endpoint offers — and because email is also the
 * claim key for guest orders. A customer who checked out as a guest before
 * registering has orders that carry no customerId at all; keying on the id alone
 * would hide exactly the history a support agent is looking for.
 */
export default async function AdminCustomerDetailPage({
  params,
}: {
  params: Promise<{ locale: string; customerId: string }>;
}) {
  const { locale: rawLocale, customerId } = await params;
  const locale = asLocale(rawLocale);
  const currency = "EUR" as CurrencyCode;

  const http = createAdminHttp(await createServerApiClient());

  let customer: Awaited<ReturnType<typeof getCustomer>>;
  try {
    customer = await getCustomer(http, customerId);
  } catch (cause) {
    if (cause instanceof AdminApiError && cause.status === 404) {
      notFound();
    }
    return (
      <>
        <PageHeader title="Customer" />
        <ErrorState
          title="This customer could not be loaded"
          message={cause instanceof Error ? cause.message : "The request failed."}
        />
      </>
    );
  }

  // Allowed to fail independently: a broken order query must not blank out the
  // profile a support agent is on the phone about.
  const orders = await listOrders(http, { email: customer.email, limit: 25 }).catch(
    () => null,
  );

  return (
    <>
      <PageHeader
        title={customer.email}
        description={
          [customer.firstName, customer.lastName].filter((p) => p !== null).join(" ") ||
          "No name on file"
        }
        actions={
          <div className="flex gap-2">
            <Badge tone={customer.role === "CUSTOMER" ? "neutral" : "progress"}>
              {customer.role}
            </Badge>
            {customer.twoFactorEnabled && <Badge tone="positive">2FA</Badge>}
            {customer.anonymisedAt !== null && <Badge tone="warning">Erased</Badge>}
          </div>
        }
      />

      {customer.anonymisedAt !== null && (
        <div className="mb-6 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          This customer exercised their right to erasure. The account is
          anonymised in place — the orders below are retained for tax and
          accounting, with identifying data removed.
        </div>
      )}

      <section className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Orders" value={String(customer.orderCount)} />
        <Stat
          label="Lifetime value"
          value={formatMoney(toMinor(customer.lifetimeValueMinor), currency, locale)}
        />
        <Stat label="Last order" value={customer.lastOrderAt?.slice(0, 10) ?? "—"} />
        <Stat
          label="Email verified"
          value={customer.emailVerifiedAt === null ? "No" : "Yes"}
        />
      </section>

      <section className="mb-8 rounded-lg border border-zinc-200 p-4">
        <h2 className="mb-2 text-sm font-semibold">Account</h2>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <Row label="Phone" value={customer.phone ?? "—"} />
          <Row label="Preferred locale" value={customer.preferredLocale} />
          <Row label="Registered" value={customer.createdAt.slice(0, 10)} />
          <Row
            label="Marketing consent"
            value={customer.marketingConsentAt?.slice(0, 10) ?? "Not given"}
          />
        </dl>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
          Order history
        </h2>
        {orders === null ? (
          <ErrorState
            title="Order history unavailable"
            message="The profile loaded, but this customer's orders could not be fetched."
          />
        ) : orders.items.length === 0 ? (
          <EmptyState title="This customer has not placed an order yet." />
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
              {orders.items.map((order) => (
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
      </section>
    </>
  );
}

function Stat({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 p-4">
      <p className="text-xs uppercase tracking-wide text-zinc-500">{label}</p>
      <p className="mt-1 font-mono text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function Row({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <>
      <dt className="text-zinc-600">{label}</dt>
      <dd>{value}</dd>
    </>
  );
}

function asLocale(value: string): Locale {
  return value === "en" ? "en" : "es";
}

function asCurrency(value: string): CurrencyCode {
  return value as CurrencyCode;
}

export const dynamic = "force-dynamic";
