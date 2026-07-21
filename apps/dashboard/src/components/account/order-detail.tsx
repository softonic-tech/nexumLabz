"use client";

import { useLocale, useTranslations } from "next-intl";
import type { AddressFields, Order, Shipment } from "@nexum/contracts";
import type { OrderDetail } from "@/lib/account";
import { Link } from "@/i18n/navigation";
import { OrderStatusBadge, PaymentStatusBadge, ShipmentStatusBadge } from "./status-badge";
import { asLocale, formatAmount, formatDate, formatDateTime } from "./format";

/**
 * A single order, in full.
 *
 * EVERY VALUE ON THIS PAGE IS A SNAPSHOT. `orderItemSchema` copies the product
 * name, variant, SKU, unit price and tax rate at order time, and this component
 * renders those copies — it never joins back to the live catalogue. That is a
 * legal requirement, not an optimisation: a product renamed or repriced next
 * year must not retroactively rewrite an invoice that has already been filed
 * for tax. The same reasoning applies to the addresses, which are snapshotted
 * columns rather than foreign keys into the address book.
 */

export interface OrderDetailViewProps {
  readonly detail: OrderDetail;
  /**
   * Signed, expiring URL for the invoice PDF. Absent until the invoices module
   * exposes a customer-facing endpoint — the section degrades to showing the
   * invoice number rather than a dead link.
   */
  readonly invoiceHref?: string;
}

export function OrderDetailView({ detail, invoiceHref }: OrderDetailViewProps) {
  const t = useTranslations("account.orderDetail");
  const locale = asLocale(useLocale());
  const { order, shipments, payment } = detail;

  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <Link
          href="/orders"
          className="inline-block text-sm text-accent-ink underline-offset-2 hover:underline"
        >
          &larr; {t("back")}
        </Link>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="font-mono text-xl font-semibold text-ink">
            {t("title", { orderNumber: order.orderNumber })}
          </h1>
          <OrderStatusBadge status={order.status} />
        </div>
        <p className="text-sm text-muted">
          <time dateTime={order.placedAt}>
            {t("placedOn", { date: formatDateTime(order.placedAt, locale) })}
          </time>
        </p>
      </header>

      <OrderItemsTable order={order} />

      <div className="grid gap-8 md:grid-cols-2">
        <OrderTotals order={order} />
        <PaymentSection order={order} payment={payment} />
      </div>

      <ShipmentsSection shipments={shipments} />

      <InvoiceSection
        order={order}
        {...(invoiceHref === undefined ? {} : { invoiceHref })}
      />

      <AddressesSection order={order} />
    </div>
  );
}

// ---------------------------------------------------------------------------

function OrderItemsTable({ order }: { readonly order: Order }) {
  const t = useTranslations("account.orderDetail");
  const locale = asLocale(useLocale());

  return (
    <section aria-labelledby="order-items-heading">
      <h2 id="order-items-heading" className="mb-3 text-base font-semibold text-ink">
        {t("itemsTitle")}
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-line text-xs uppercase tracking-wide text-muted2">
              <th scope="col" className="py-2.5 pr-4 font-medium">
                {t("colProduct")}
              </th>
              <th scope="col" className="py-2.5 pr-4 text-right font-medium">
                {t("colQuantity")}
              </th>
              <th scope="col" className="py-2.5 pr-4 text-right font-medium">
                {t("colUnitPrice")}
              </th>
              <th scope="col" className="py-2.5 text-right font-medium">
                {t("colLineTotal")}
              </th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.id} className="border-b border-line last:border-0">
                <td className="py-3 pr-4">
                  <span className="block font-medium text-ink">
                    {item.productName}
                  </span>
                  {item.variantName === null ? null : (
                    <span className="block text-muted">{item.variantName}</span>
                  )}
                  <span className="mt-0.5 block font-mono text-xs text-muted2">
                    {t("sku", { sku: item.sku })}
                  </span>
                  {/* Lot traceability is contractually promised in the public FAQ,
                      so it is surfaced here rather than kept as internal metadata. */}
                  {item.batchLotCode === null ? null : (
                    <span className="mt-0.5 block font-mono text-xs text-muted2">
                      {t("batch", { lot: item.batchLotCode })}
                    </span>
                  )}
                </td>
                <td className="py-3 pr-4 text-right tabular-nums text-ink2">
                  {item.quantity}
                </td>
                <td className="py-3 pr-4 text-right tabular-nums text-ink2">
                  {formatAmount(item.unitPriceGross, order.currency, locale)}
                </td>
                <td className="py-3 text-right font-medium tabular-nums text-ink">
                  {formatAmount(item.lineTotalGross, order.currency, locale)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------

function OrderTotals({ order }: { readonly order: Order }) {
  const t = useTranslations("account.orderDetail");
  const locale = asLocale(useLocale());
  const money = (amount: Order["grandTotal"]): string =>
    formatAmount(amount, order.currency, locale);

  return (
    <section aria-labelledby="order-totals-heading">
      <h2
        id="order-totals-heading"
        className="mb-3 text-base font-semibold text-ink"
      >
        {t("totalsTitle")}
      </h2>
      <dl className="space-y-2 text-sm">
        <Row label={t("subtotal")} value={money(order.subtotal)} />

        {/* Rendered only when non-zero: a "-0,00 €" discount line is noise that
            makes customers wonder what they lost. */}
        {order.discountTotal > 0 ? (
          <Row label={t("discount")} value={`-${money(order.discountTotal)}`} />
        ) : null}

        <Row label={t("shipping")} value={money(order.shippingTotal)} />
        <Row label={t("tax")} value={money(order.taxTotal)} muted />

        <div className="flex items-baseline justify-between border-t border-line pt-2">
          <dt className="text-base font-semibold text-ink">{t("grandTotal")}</dt>
          <dd className="text-base font-semibold tabular-nums text-ink">
            {money(order.grandTotal)}
          </dd>
        </div>

        {order.refundedTotal > 0 ? (
          <Row label={t("refunded")} value={`-${money(order.refundedTotal)}`} />
        ) : null}
      </dl>
    </section>
  );
}

function Row({
  label,
  value,
  muted = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly muted?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between">
      <dt className={muted ? "text-muted2" : "text-muted"}>{label}</dt>
      <dd
        className={`tabular-nums ${muted ? "text-muted2" : "text-ink"}`}
      >
        {value}
      </dd>
    </div>
  );
}

// ---------------------------------------------------------------------------

function PaymentSection({
  order,
  payment,
}: {
  readonly order: Order;
  readonly payment: OrderDetail["payment"];
}) {
  const t = useTranslations("account.orderDetail");
  const locale = asLocale(useLocale());

  return (
    <section aria-labelledby="order-payment-heading">
      <h2
        id="order-payment-heading"
        className="mb-3 text-base font-semibold text-ink"
      >
        {t("paymentTitle")}
      </h2>

      {payment === null ? (
        // No payment record. The ORDER status still tells the customer where
        // they stand, and "awaiting payment" is the one case where saying
        // nothing would read as a failed purchase.
        <p className="text-sm text-muted">
          {order.status === "PENDING" || order.status === "AWAITING_PAYMENT"
            ? t("paymentPending")
            : order.status === "FAILED"
              ? t("paymentFailed")
              : t("paymentNone")}
        </p>
      ) : (
        <div className="space-y-2 text-sm">
          <PaymentStatusBadge status={payment.status} />
          {payment.cardBrand === null || payment.cardLast4 === null ? null : (
            <p className="text-ink2">
              {t("paymentCard", {
                brand: payment.cardBrand,
                last4: payment.cardLast4,
              })}
            </p>
          )}
          {payment.capturedAt === null ? null : (
            <p className="text-muted">
              <time dateTime={payment.capturedAt}>
                {formatDateTime(payment.capturedAt, locale)}
              </time>
            </p>
          )}
          {payment.failureMessage === null ? null : (
            <p className="text-warn">{payment.failureMessage}</p>
          )}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------

function ShipmentsSection({ shipments }: { readonly shipments: readonly Shipment[] }) {
  const t = useTranslations("account.orderDetail");
  const locale = asLocale(useLocale());

  return (
    <section aria-labelledby="order-shipments-heading">
      <h2
        id="order-shipments-heading"
        className="mb-3 text-base font-semibold text-ink"
      >
        {t("shipmentsTitle")}
      </h2>

      {shipments.length === 0 ? (
        <p className="text-sm text-muted">{t("shipmentsEmpty")}</p>
      ) : (
        <ul className="space-y-3">
          {/* One order can ship as several parcels — tracking lives on the
              shipment, not the order, precisely so partial shipment is
              representable rather than approximated. */}
          {shipments.map((shipment) => (
            <li
              key={shipment.id}
              className="rounded-lg border border-line p-4 text-sm"
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <ShipmentStatusBadge status={shipment.status} />
                <span className="text-ink2">
                  {t("carrier")}: <span className="font-medium">{shipment.carrier}</span>
                </span>
              </div>

              {shipment.trackingNumber === null ? null : (
                <p className="mt-2 font-mono text-xs text-muted">
                  {t("trackingNumber")}: {shipment.trackingNumber}
                </p>
              )}

              {shipment.trackingUrl === null ? null : (
                <a
                  href={shipment.trackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-block text-accent-ink underline-offset-2 hover:underline"
                >
                  {t("trackShipment")}
                </a>
              )}

              {shipment.deliveredAt !== null ? (
                <p className="mt-2 text-muted">
                  <time dateTime={shipment.deliveredAt}>
                    {t("deliveredOn", {
                      date: formatDate(shipment.deliveredAt, locale),
                    })}
                  </time>
                </p>
              ) : shipment.shippedAt !== null ? (
                <p className="mt-2 text-muted">
                  <time dateTime={shipment.shippedAt}>
                    {t("shippedOn", { date: formatDate(shipment.shippedAt, locale) })}
                  </time>
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------

function InvoiceSection({
  order,
  invoiceHref,
}: {
  readonly order: Order;
  readonly invoiceHref?: string;
}) {
  const t = useTranslations("account.orderDetail");

  return (
    <section aria-labelledby="order-invoice-heading">
      <h2
        id="order-invoice-heading"
        className="mb-3 text-base font-semibold text-ink"
      >
        {t("invoiceTitle")}
      </h2>

      {/* Invoice numbers come from a gap-free sequence allocated at PAID only,
          so a null number is the normal state of an unpaid order, not an error. */}
      {order.invoiceNumber === null ? (
        <p className="text-sm text-muted">{t("invoicePending")}</p>
      ) : (
        <div className="space-y-2 text-sm">
          <p className="font-mono text-ink2">
            {t("invoiceNumber", { number: order.invoiceNumber })}
          </p>
          {invoiceHref === undefined ? null : (
            <a
              href={invoiceHref}
              className="inline-block rounded-md border border-line px-3 py-1.5 font-medium text-ink2 hover:bg-surface"
            >
              {t("invoiceDownload")}
            </a>
          )}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------

function AddressesSection({ order }: { readonly order: Order }) {
  const t = useTranslations("account.orderDetail");

  return (
    <section aria-labelledby="order-addresses-heading">
      <h2
        id="order-addresses-heading"
        className="mb-3 text-base font-semibold text-ink"
      >
        {t("addressesTitle")}
      </h2>
      <div className="grid gap-6 sm:grid-cols-2">
        <div>
          <h3 className="mb-1.5 text-sm font-medium text-ink2">
            {t("shippingAddress")}
          </h3>
          <AddressBlock address={order.shippingAddress} />
        </div>
        <div>
          <h3 className="mb-1.5 text-sm font-medium text-ink2">
            {t("billingAddress")}
          </h3>
          <AddressBlock address={order.billingAddress} />
        </div>
      </div>
    </section>
  );
}

export function AddressBlock({ address }: { readonly address: AddressFields }) {
  const lines: readonly (string | null)[] = [
    `${address.firstName} ${address.lastName}`,
    address.company,
    address.line1,
    address.line2,
    `${address.postalCode} ${address.city}`,
    address.region,
    address.countryCode,
  ];

  return (
    <address className="text-sm not-italic leading-6 text-muted">
      {lines
        .filter((line): line is string => line !== null && line.trim().length > 0)
        .map((line, index) => (
          <span key={`${line}-${index}`} className="block">
            {line}
          </span>
        ))}
    </address>
  );
}
