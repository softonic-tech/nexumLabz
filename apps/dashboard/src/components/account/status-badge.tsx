"use client";

import { useTranslations } from "next-intl";
import type { OrderStatus, PaymentStatus, ShipmentStatus } from "@nexum/contracts";

/**
 * Status badges for orders, payments and shipments.
 *
 * The label always comes from the message catalogue keyed by the ENUM MEMBER,
 * never from prettifying the raw value. `"PARTIALLY_REFUNDED"` -> "Partially
 * refunded" via string manipulation would ship an English-shaped label to a
 * Spanish-default store, and would silently start rendering raw enum names the
 * day a new status is added.
 *
 * Colour is never the only signal — each badge carries its text label, so the
 * status survives greyscale printing and colour-blind viewers (WCAG 1.4.1).
 */

type Tone = "neutral" | "info" | "progress" | "success" | "warning" | "danger";

/**
 * Tone colours, drawn from the shell's alert palette rather than Tailwind's.
 *
 * `success` and `danger` reuse the exact values behind `.alert--ok` and
 * `.alert--error`, and `progress` reuses the brand accent, so a DELIVERED badge
 * is the same green as a success banner instead of a near-miss of it. `info` and
 * `warning` have no alert equivalent and are defined here in the same idiom.
 */
const TONE_CLASS: Readonly<Record<Tone, string>> = {
  neutral: "bg-surface text-ink2 ring-[var(--line)]",
  info: "bg-[rgba(43,47,217,0.06)] text-accent-ink ring-[rgba(43,47,217,0.18)]",
  progress: "bg-[var(--accent-soft)] text-accent-ink ring-[rgba(43,47,217,0.22)]",
  success: "bg-[rgba(31,122,77,0.08)] text-[#17603c] ring-[rgba(31,122,77,0.26)]",
  warning: "bg-[rgba(176,120,19,0.09)] text-[#8a5d0c] ring-[rgba(176,120,19,0.26)]",
  danger: "bg-[rgba(194,68,47,0.07)] text-[#8c2f1f] ring-[rgba(194,68,47,0.28)]",
};

/**
 * Exhaustive by construction: `Record<OrderStatus, Tone>` means adding a status
 * to the contract enum fails the dashboard typecheck until it is given a tone.
 * That is the cheapest possible guard against a new status rendering unstyled.
 */
const ORDER_TONE: Readonly<Record<OrderStatus, Tone>> = {
  PENDING: "neutral",
  AWAITING_PAYMENT: "warning",
  PAID: "success",
  // Deliberately "danger" and deliberately NOT the same tone as
  // AWAITING_PAYMENT: the order is frozen pending a human decision about money
  // that may already have moved.
  PAYMENT_MISMATCH: "danger",
  FULFILLING: "progress",
  SHIPPED: "info",
  DELIVERED: "success",
  CANCELLED: "neutral",
  REFUNDED: "danger",
  PARTIALLY_REFUNDED: "warning",
  FAILED: "danger",
};

const PAYMENT_TONE: Readonly<Record<PaymentStatus, Tone>> = {
  REQUIRES_PAYMENT_METHOD: "warning",
  REQUIRES_ACTION: "warning",
  PROCESSING: "progress",
  SUCCEEDED: "success",
  FAILED: "danger",
  CANCELLED: "neutral",
};

const SHIPMENT_TONE: Readonly<Record<ShipmentStatus, Tone>> = {
  PENDING: "neutral",
  IN_TRANSIT: "info",
  DELIVERED: "success",
  RETURNED: "warning",
  LOST: "danger",
};

interface BadgeProps {
  readonly tone: Tone;
  readonly label: string;
}

function Badge({ tone, label }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${TONE_CLASS[tone]}`}
    >
      {label}
    </span>
  );
}

export interface OrderStatusBadgeProps {
  readonly status: OrderStatus;
}

export function OrderStatusBadge({ status }: OrderStatusBadgeProps) {
  const t = useTranslations("account.orderStatus");
  return <Badge tone={ORDER_TONE[status]} label={t(status)} />;
}

export interface PaymentStatusBadgeProps {
  readonly status: PaymentStatus;
}

export function PaymentStatusBadge({ status }: PaymentStatusBadgeProps) {
  const t = useTranslations("account.paymentStatus");
  return <Badge tone={PAYMENT_TONE[status]} label={t(status)} />;
}

export interface ShipmentStatusBadgeProps {
  readonly status: ShipmentStatus;
}

export function ShipmentStatusBadge({ status }: ShipmentStatusBadgeProps) {
  const t = useTranslations("account.shipmentStatus");
  return <Badge tone={SHIPMENT_TONE[status]} label={t(status)} />;
}
