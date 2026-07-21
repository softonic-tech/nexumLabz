import { Injectable } from "@nestjs/common";
import { ORDER_STATUS_TRANSITIONS, type OrderStatus } from "@nexum/contracts";

/**
 * Order state transitions, as far as the payments module is concerned.
 *
 * PROVISIONAL — see followUps. Spec §13 says the OrdersModule domain service is
 * the ONLY thing that may set `order.status`, and that it throws on an illegal
 * transition. That module is still a placeholder, so this port stands in for it:
 * the payments module depends on the INTERFACE, and the integration pass rebinds
 * `ORDER_STATE_PORT` to the real OrdersModule service without touching a line of
 * payments code.
 *
 * The default implementation reads `ORDER_STATUS_TRANSITIONS` from
 * @nexum/contracts — the same table the dashboard's status dropdown and the
 * orders tests read — so there is no second copy of the transition graph here to
 * drift out of sync.
 */
export class IllegalOrderTransitionError extends Error {
  constructor(
    readonly from: OrderStatus,
    readonly to: OrderStatus,
  ) {
    super(`Illegal order transition ${from} -> ${to}`);
    this.name = "IllegalOrderTransitionError";
  }
}

export interface OrderStatePort {
  canTransition(from: OrderStatus, to: OrderStatus): boolean;

  /** Throws `IllegalOrderTransitionError` rather than coercing. */
  assertTransition(from: OrderStatus, to: OrderStatus): void;
}

export const ORDER_STATE_PORT = Symbol("ORDER_STATE_PORT");

@Injectable()
export class TransitionTableOrderState implements OrderStatePort {
  canTransition(from: OrderStatus, to: OrderStatus): boolean {
    return ORDER_STATUS_TRANSITIONS[from].includes(to);
  }

  assertTransition(from: OrderStatus, to: OrderStatus): void {
    if (!this.canTransition(from, to)) {
      throw new IllegalOrderTransitionError(from, to);
    }
  }
}

/**
 * Is the order already at (or past) the state this event wants to set?
 *
 * Stripe delivers events OUT OF ORDER and retries aggressively, so
 * `checkout.session.completed` and `payment_intent.succeeded` routinely both
 * arrive wanting PAID. They carry different event ids, so the `stripe_event`
 * dedupe does not collapse them — the second must be recognised as a no-op here
 * instead of throwing PAID -> PAID at the transition table.
 *
 * This is the "handler is either commutative or gated by the state machine"
 * requirement from spec §9, made explicit.
 */
export function isRedundantTransition(
  current: OrderStatus,
  target: OrderStatus,
): boolean {
  if (current === target) {
    return true;
  }

  // Once money has been refunded or the order cancelled, a late "succeeded"
  // event must never walk the order back to PAID.
  const TERMINAL: readonly OrderStatus[] = [
    "CANCELLED",
    "REFUNDED",
    "PARTIALLY_REFUNDED",
    "FAILED",
  ];

  if (target === "PAID" && TERMINAL.includes(current)) {
    return true;
  }

  // A payment-failure event arriving after the order is demonstrably paid or
  // beyond is stale; the successful attempt is the truth.
  const PAID_OR_BEYOND: readonly OrderStatus[] = [
    "PAID",
    "FULFILLING",
    "SHIPPED",
    "DELIVERED",
  ];

  if (target === "FAILED" && PAID_OR_BEYOND.includes(current)) {
    return true;
  }

  return false;
}
