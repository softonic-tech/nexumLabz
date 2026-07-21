import { z } from "zod";

/**
 * Every closed domain vocabulary in the platform.
 *
 * These are the single source of truth: the Prisma enums in libs/db mirror these
 * names exactly, and libs/contracts/src/lib/enums.test.ts pins the members so a
 * schema drift between the DB and the wire cannot land silently.
 */

/** Authorisation role. Re-read from the DB session row on every request — never trusted from a token (spec §8). */
export const roleSchema = z.enum(["CUSTOMER", "STAFF", "ADMIN"]);
export type Role = z.infer<typeof roleSchema>;

export const addressTypeSchema = z.enum(["SHIPPING", "BILLING"]);
export type AddressType = z.infer<typeof addressTypeSchema>;

/** ARCHIVED is never deleted: orders and invoices reference products forever. */
export const productStatusSchema = z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]);
export type ProductStatus = z.infer<typeof productStatusSchema>;

/**
 * Order lifecycle. The OrdersModule state machine THROWS on an illegal
 * transition rather than coercing (spec §13) — Stripe delivers events out of
 * order, and coercion is how a refunded order silently becomes PAID again.
 */
export const orderStatusSchema = z.enum([
  "PENDING",
  "AWAITING_PAYMENT",
  "PAID",
  "FULFILLING",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
  "FAILED",
]);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

/**
 * The legal transition graph. Exported so the domain service, the dashboard's
 * status dropdown and the tests all read the SAME map — three copies of this
 * table drifting apart is a guaranteed production incident.
 */
export const ORDER_STATUS_TRANSITIONS: Readonly<
  Record<OrderStatus, readonly OrderStatus[]>
> = {
  PENDING: ["AWAITING_PAYMENT", "CANCELLED", "FAILED"],
  AWAITING_PAYMENT: ["PAID", "CANCELLED", "FAILED"],
  PAID: ["FULFILLING", "CANCELLED", "REFUNDED", "PARTIALLY_REFUNDED"],
  FULFILLING: ["SHIPPED", "CANCELLED", "REFUNDED", "PARTIALLY_REFUNDED"],
  SHIPPED: ["DELIVERED", "REFUNDED", "PARTIALLY_REFUNDED"],
  DELIVERED: ["REFUNDED", "PARTIALLY_REFUNDED"],
  // Terminal states. Nothing leaves them.
  CANCELLED: [],
  REFUNDED: [],
  PARTIALLY_REFUNDED: ["REFUNDED"],
  FAILED: [],
};

export const paymentStatusSchema = z.enum([
  "REQUIRES_PAYMENT_METHOD",
  "REQUIRES_ACTION",
  "PROCESSING",
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
]);
export type PaymentStatus = z.infer<typeof paymentStatusSchema>;

export const paymentProviderSchema = z.enum(["STRIPE"]);
export type PaymentProvider = z.infer<typeof paymentProviderSchema>;

export const refundStatusSchema = z.enum([
  "PENDING",
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
]);
export type RefundStatus = z.infer<typeof refundStatusSchema>;

export const refundReasonSchema = z.enum([
  "REQUESTED_BY_CUSTOMER",
  "DUPLICATE",
  "FRAUDULENT",
  "WITHDRAWAL_RIGHT",
  "DAMAGED",
  "OTHER",
]);
export type RefundReason = z.infer<typeof refundReasonSchema>;

export const shipmentStatusSchema = z.enum([
  "PENDING",
  "IN_TRANSIT",
  "DELIVERED",
  "RETURNED",
  "LOST",
]);
export type ShipmentStatus = z.infer<typeof shipmentStatusSchema>;

/**
 * Inventory ledger movement kinds. The ledger is append-only, so the CURRENT
 * stock integer is always reconstructable by replaying these — which is the
 * only way to settle an oversell dispute after the fact.
 */
export const inventoryMovementSchema = z.enum([
  "SALE",
  "RESTOCK",
  "RETURN",
  "ADJUSTMENT",
  "RESERVATION",
  "RESERVATION_RELEASE",
]);
export type InventoryMovement = z.infer<typeof inventoryMovementSchema>;

export const discountTypeSchema = z.enum([
  "PERCENTAGE",
  "FIXED_AMOUNT",
  "FREE_SHIPPING",
]);
export type DiscountType = z.infer<typeof discountTypeSchema>;

/**
 * Tax class. Supplements are reduced-rate in some member states and standard in
 * others, so the class is a per-product property, not a global constant.
 * ZERO_RATED covers B2B reverse charge.
 */
export const taxClassSchema = z.enum(["STANDARD", "REDUCED", "ZERO_RATED"]);
export type TaxClass = z.infer<typeof taxClassSchema>;

/** Transactional templates only. Marketing mail is a separate, consent-gated system. */
export const emailTemplateKeySchema = z.enum([
  "verify-email",
  "reset-password",
  "order-confirmation",
  "payment-receipt",
  "payment-failed",
  "shipping-confirmation",
  "delivery-confirmation",
  "refund-confirmation",
  "order-cancelled",
  "admin-new-order",
  "contact-autoreply",
]);
export type EmailTemplateKey = z.infer<typeof emailTemplateKeySchema>;

export const emailStatusSchema = z.enum([
  "QUEUED",
  "SENT",
  "DELIVERED",
  "BOUNCED",
  "COMPLAINED",
  "FAILED",
]);
export type EmailStatus = z.infer<typeof emailStatusSchema>;

export const returnStatusSchema = z.enum([
  "REQUESTED",
  "APPROVED",
  "REJECTED",
  "IN_TRANSIT",
  "RECEIVED",
  "REFUNDED",
]);
export type ReturnStatus = z.infer<typeof returnStatusSchema>;
