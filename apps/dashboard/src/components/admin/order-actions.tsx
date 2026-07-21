"use client";

import { useRouter } from "@/i18n/navigation";
import type { CurrencyCode, Locale, OrderStatus } from "@nexum/contracts";
import { requestRefundAction, transitionOrderAction } from "@/lib/admin/actions";
import type { CreateRefundRequest } from "@/lib/admin/schemas";
import { canRefund } from "@/lib/admin/order-status";
import { OrderStatusControl } from "./order-status-control";
import { RefundForm } from "./refund-form";

export interface OrderActionsProps {
  readonly orderNumber: string;
  readonly status: OrderStatus;
  readonly currency: CurrencyCode;
  readonly locale: Locale;
  readonly remainingRefundable: number;
}

/**
 * The client boundary for the two mutating controls on an order.
 *
 * `router.refresh()` after a successful mutation re-runs the SERVER component
 * above, so the order detail, its timeline and its totals all come back from the
 * API rather than being patched locally. Optimistically updating a status here
 * would let the screen disagree with the state machine the moment the API
 * applied a rule the client did not model — and the state machine deliberately
 * has rules the client does not model.
 *
 * The router comes from `@/i18n/navigation`, not `next/navigation` — the
 * repo-wide `no-restricted-imports` rule grants that module the only exemption,
 * because a bare `next/navigation` router produces hrefs that drop the locale
 * prefix and silently kick English users back to Spanish on the next click.
 */
export function OrderActions({
  orderNumber,
  status,
  currency,
  locale,
  remainingRefundable,
}: OrderActionsProps) {
  const router = useRouter();

  async function handleTransition(
    next: OrderStatus,
    note: string | undefined,
  ): Promise<void> {
    const result = await transitionOrderAction(orderNumber, next, note);
    if (!result.ok) {
      // Thrown so the control renders the API's own reason — a 409 from the
      // state machine explains itself far better than "something went wrong".
      throw new Error(result.message);
    }
    router.refresh();
  }

  async function handleRefund(
    body: CreateRefundRequest,
    idempotencyKey: string,
  ): Promise<void> {
    const result = await requestRefundAction(orderNumber, body, idempotencyKey);
    if (!result.ok) {
      throw new Error(result.message);
    }
    router.refresh();
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <OrderStatusControl current={status} onTransition={handleTransition} />

      {canRefund(status, remainingRefundable) && (
        <RefundForm
          currency={currency}
          locale={locale}
          remainingRefundable={remainingRefundable}
          onSubmit={handleRefund}
        />
      )}
    </div>
  );
}
