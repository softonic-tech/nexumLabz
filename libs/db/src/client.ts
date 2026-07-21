import { PrismaClient } from "@prisma/client";

export { Prisma, PrismaClient } from "@prisma/client";

/**
 * Re-export the generated enums and model types so the rest of the workspace
 * imports them from `@nexum/db` rather than reaching into `@prisma/client`
 * directly. That indirection is what makes the ORM replaceable, and it keeps
 * `@prisma/client` off every other project's dependency surface.
 */
export type {
  Address,
  AuditLogEntry,
  // AuthToken and RecoveryCode were missing from this list, so the auth module
  // had to reconstruct AuthToken via `Prisma.AuthTokenGetPayload<...>` — a
  // workaround that produces the right type today but silently diverges the
  // moment the model gains a field. Exported here so there is one name for it.
  AuthToken,
  Batch,
  Cart,
  CartItem,
  Category,
  ConsentRecord,
  Customer,
  Discount,
  DiscountRedemption,
  Dispute,
  EmailEvent,
  EmailSuppression,
  IdempotencyRecord,
  InventoryItem,
  InventoryLedgerEntry,
  MediaAsset,
  Order,
  OrderEvent,
  OrderItem,
  OutboxMessage,
  Payment,
  PriceHistory,
  Product,
  ProductTranslation,
  ProductVariant,
  RecoveryCode,
  Refund,
  RefreshToken,
  ReturnRequest,
  Session,
  Shipment,
  ShipmentItem,
  ShippingRate,
  ShippingZone,
  StockReservation,
  StripeEvent,
  TaxRate,
} from "@prisma/client";

export {
  AddressType,
  DiscountType,
  EmailStatus,
  InventoryMovement,
  Locale,
  OrderStatus,
  PaymentProvider,
  PaymentStatus,
  ProductStatus,
  RefundReason,
  RefundStatus,
  ReturnStatus,
  Role,
  ShipmentStatus,
  TaxClass,
} from "@prisma/client";

export interface PrismaClientOptions {
  readonly databaseUrl: string;
  readonly logQueries?: boolean;
}

/**
 * Build a PrismaClient.
 *
 * Takes the URL explicitly rather than letting Prisma read `process.env`, so the
 * validated config from @nexum/config is the only path a connection string can
 * take into the process. That is what makes the fail-fast guarantee real: if
 * Prisma read the env itself, an unvalidated URL could still get through.
 */
export function createPrismaClient(options: PrismaClientOptions): PrismaClient {
  return new PrismaClient({
    datasources: { db: { url: options.databaseUrl } },
    log: options.logQueries === true ? ["query", "warn", "error"] : ["warn", "error"],
  });
}
