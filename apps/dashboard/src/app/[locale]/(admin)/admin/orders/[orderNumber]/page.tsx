import { notFound } from "next/navigation";
import type { AddressFields, CurrencyCode, Locale } from "@nexum/contracts";
import { formatMoney, subtract } from "@nexum/money";
import { createServerApiClient } from "@/lib/api/client";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import { getOrder } from "@/lib/admin/api";
import { AdminApiError } from "@/lib/admin/http";
import { ORDER_STATUS_TONE } from "@/lib/admin/order-status";
import { OrderActions } from "@/components/admin/order-actions";
import {
  Badge,
  ErrorState,
  PageHeader,
  TableShell,
  Td,
  Th,
} from "@/components/admin/primitives";

/**
 * One order, in full.
 *
 * Every line is a SNAPSHOT taken at order time — product name, SKU, unit price,
 * tax rate and shipped batch are all copied onto the order rather than joined to
 * the live catalogue. Rendering them from the live product would retroactively
 * rewrite an invoice that has already been filed for tax, which is why this page
 * never looks a product up.
 */
export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ locale: string; orderNumber: string }>;
}) {
  const { locale: rawLocale, orderNumber } = await params;
  const locale = asLocale(rawLocale);

  const http = createAdminHttp(await createServerApiClient());

  let order: Awaited<ReturnType<typeof getOrder>>;
  try {
    order = await getOrder(http, orderNumber);
  } catch (cause) {
    if (cause instanceof AdminApiError && cause.status === 404) {
      notFound();
    }
    return (
      <>
        <PageHeader title={orderNumber} />
        <ErrorState
          title="This order could not be loaded"
          message={cause instanceof Error ? cause.message : "The request failed."}
        />
      </>
    );
  }

  const currency = asCurrency(order.currency);
  // Through @nexum/money's `subtract`, not a bare `-`: the operands are branded
  // Minor values and the result must stay one. Plain arithmetic silently
  // produces an unbranded number.
  const remaining = subtract(order.grandTotal, order.refundedTotal);

  return (
    <>
      <PageHeader
        title={order.orderNumber}
        description={`${order.email} · placed ${order.placedAt.slice(0, 10)}`}
        actions={<Badge tone={ORDER_STATUS_TONE[order.status]}>{order.status}</Badge>}
      />

      <section className="mb-8">
        <TableShell>
          <thead>
            <tr>
              <Th>Item</Th>
              <Th>SKU</Th>
              <Th>Batch</Th>
              <Th>Qty</Th>
              <Th>Unit (incl. VAT)</Th>
              <Th>Tax</Th>
              <Th>Line total</Th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.id}>
                <Td>
                  {item.productName}
                  {item.variantName !== null && (
                    <span className="text-zinc-500"> · {item.variantName}</span>
                  )}
                </Td>
                <Td>
                  <span className="font-mono text-xs">{item.sku}</span>
                </Td>
                {/* The shipped lot. The live Spanish FAQ contractually promises
                    batch traceability on every order, so this is a commitment
                    rather than a nicety. */}
                <Td>
                  <span className="font-mono text-xs">{item.batchLotCode ?? "—"}</span>
                </Td>
                <Td numeric>{item.quantity}</Td>
                <Td numeric>{formatMoney(item.unitPriceGross, currency, locale)}</Td>
                <Td numeric>{formatMoney(item.taxAmount, currency, locale)}</Td>
                <Td numeric>{formatMoney(item.lineTotalGross, currency, locale)}</Td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      </section>

      <section className="mb-8 grid gap-6 lg:grid-cols-3">
        <div className="rounded-lg border border-zinc-200 p-4">
          <h2 className="mb-2 text-sm font-semibold">Totals</h2>
          <dl className="space-y-1 text-sm">
            <Total label="Subtotal" value={formatMoney(order.subtotal, currency, locale)} />
            <Total
              label="Discount"
              value={formatMoney(order.discountTotal, currency, locale)}
            />
            <Total
              label="Shipping"
              value={formatMoney(order.shippingTotal, currency, locale)}
            />
            <Total label="Tax" value={formatMoney(order.taxTotal, currency, locale)} />
            <Total
              label="Grand total"
              value={formatMoney(order.grandTotal, currency, locale)}
              emphasis
            />
            {order.refundedTotal > 0 && (
              <Total
                label="Refunded"
                value={formatMoney(order.refundedTotal, currency, locale)}
              />
            )}
          </dl>
          {order.invoiceNumber !== null && (
            <p className="mt-3 text-xs text-zinc-500">
              Invoice <span className="font-mono">{order.invoiceNumber}</span>
            </p>
          )}
        </div>

        <AddressPanel title="Shipping address" address={order.shippingAddress} />
        <AddressPanel title="Billing address" address={order.billingAddress} />
      </section>

      <section className="mb-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
          Actions
        </h2>
        <OrderActions
          orderNumber={order.orderNumber}
          status={order.status}
          currency={currency}
          locale={locale}
          remainingRefundable={remaining}
        />
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
          Timeline
        </h2>
        {order.events.length === 0 ? (
          <p className="text-sm text-zinc-600">No events recorded.</p>
        ) : (
          <ol className="space-y-2">
            {order.events.map((event) => (
              <li
                key={event.id}
                className="rounded border border-zinc-200 px-3 py-2 text-sm"
              >
                <span className="font-mono text-xs text-zinc-500">
                  {event.createdAt.slice(0, 19).replace("T", " ")}
                </span>{" "}
                <span className="font-medium">{event.type}</span>
                {event.isInternal && (
                  <span className="ml-2">
                    <Badge tone="warning">Internal</Badge>
                  </span>
                )}
                <p className="mt-0.5 text-zinc-700">{event.message}</p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}

function Total({
  label,
  value,
  emphasis = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly emphasis?: boolean;
}) {
  return (
    <div className={`flex justify-between ${emphasis ? "font-semibold" : ""}`}>
      <dt className="text-zinc-600">{label}</dt>
      <dd className="font-mono tabular-nums">{value}</dd>
    </div>
  );
}

function AddressPanel({
  title,
  address,
}: {
  readonly title: string;
  readonly address: AddressFields;
}) {
  return (
    <div className="rounded-lg border border-zinc-200 p-4">
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      <address className="text-sm not-italic text-zinc-700">
        {address.firstName} {address.lastName}
        {address.company !== null && <br />}
        {address.company}
        <br />
        {address.line1}
        {address.line2 !== null && (
          <>
            <br />
            {address.line2}
          </>
        )}
        <br />
        {address.postalCode} {address.city}
        {address.region !== null && `, ${address.region}`}
        <br />
        {address.countryCode}
      </address>
    </div>
  );
}

function asLocale(value: string): Locale {
  return value === "en" ? "en" : "es";
}

function asCurrency(value: string): CurrencyCode {
  return value as CurrencyCode;
}

export const dynamic = "force-dynamic";
