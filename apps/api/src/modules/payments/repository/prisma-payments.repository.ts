import { Injectable } from "@nestjs/common";
import { type CurrencyCode, type Minor, toMinor } from "@nexum/contracts";
import { Prisma } from "@nexum/db";

import { PrismaService } from "../../prisma/prisma.service";
import type {
  CatalogProductSnapshot,
  CatalogVariantSnapshot,
  JsonObject,
  OrderLineSnapshot,
  OrderSnapshot,
  PaymentSnapshot,
  PaymentsRepository,
  PaymentsWriter,
  RecordDisputeInput,
  RecordPaymentAttemptInput,
  ProviderOrderReference,
  RecordRefundInput,
  UpdatePaymentInput,
  UpsertSettlementPaymentInput,
} from "./payments.repository";
import type { OrderStatus } from "@nexum/contracts";

/**
 * Prisma-backed implementation of the payments persistence port.
 *
 * This adapter is the ONLY place where a raw Postgres `Int` becomes a branded
 * `Minor`. Doing the conversion here — once, at the edge — is what lets every
 * service above it do arithmetic through @nexum/money with the compiler
 * guaranteeing no unbranded number ever reaches a money calculation.
 */

/** Internal sentinel: a duplicate provider event, distinguished from any other P2002. */
class DuplicateProviderEventError extends Error {
  constructor() {
    super("Provider event already processed");
    this.name = "DuplicateProviderEventError";
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
  );
}

/**
 * Canonical UUID shape, checked before a correlation value is cast to `uuid`.
 *
 * `order.id` is `@db.Uuid`, so comparing it against arbitrary text makes Postgres
 * raise `invalid input syntax for type uuid` — and inside the webhook transaction
 * that aborts everything, turning "we could not correlate this event" into a 500.
 * The value comes from a signed but externally-authored body, so it is validated
 * for shape before it reaches SQL.
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `Prisma.JsonValue` -> a display string, without trusting its shape. */
function readLocalisedName(value: Prisma.JsonValue | null): string | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  for (const locale of ["en", "es"] as const) {
    const candidate = value[locale];
    if (typeof candidate === "string" && candidate.length > 0) {
      return candidate;
    }
  }

  return null;
}

/**
 * The write surface, bound to either a transaction client or the base client.
 * Both satisfy the same delegate API, which is why one class covers both.
 */
class PrismaPaymentsWriter implements PaymentsWriter {
  constructor(protected readonly db: Prisma.TransactionClient) {}

  // --- Reads ---------------------------------------------------------------

  async findOrderById(orderId: string): Promise<OrderSnapshot | null> {
    return this.toOrderSnapshot(
      await this.db.order.findUnique({ where: { id: orderId } }),
    );
  }

  async findOrderByNumber(orderNumber: string): Promise<OrderSnapshot | null> {
    return this.toOrderSnapshot(
      await this.db.order.findUnique({ where: { orderNumber } }),
    );
  }

  /**
   * Correlate, AND LOCK THE ROW WE CORRELATED TO.
   *
   * Two statements rather than one raw select of every column: `SELECT "id" …
   * FOR UPDATE` takes the lock, and the ordinary `findUnique` that follows reads
   * the snapshot through Prisma's own mapping. Under READ COMMITTED each
   * statement takes a fresh snapshot, so the read after the lock sees whatever
   * the transaction we just queued behind committed — which is the entire point.
   * Doing it as one raw query would mean hand-mapping twelve columns here and a
   * second place for the snapshot shape to drift.
   *
   * WHY A LOCK AT ALL: see the port doc on `findOrderByProviderReference`. In
   * short, every webhook handler is a read-then-write on `order.status`, and
   * `payment/succeeded` + `order/paid` arrive concurrently with different event
   * ids, so `provider_event` alone does not serialise them.
   *
   * A reference that matches nothing locks nothing and returns null, which is
   * correct: there is no row to protect.
   */
  async findOrderByProviderReference(
    reference: ProviderOrderReference,
  ): Promise<OrderSnapshot | null> {
    const lockedId = await this.lockOrderIdByReference(reference);

    return lockedId === null ? null : this.findOrderById(lockedId);
  }

  private async lockOrderIdByReference(
    reference: ProviderOrderReference,
  ): Promise<string | null> {
    const rows = await this.selectOrderIdForUpdate(reference);
    const first = rows[0];

    // `$queryRaw`'s generic is an assertion, not a check — so the one field we
    // read is narrowed rather than trusted.
    return typeof first?.id === "string" ? first.id : null;
  }

  private selectOrderIdForUpdate(
    reference: ProviderOrderReference,
  ): Promise<readonly { readonly id: unknown }[]> {
    switch (reference.kind) {
      // Rank 2. `cartToken` is our own order UUID round-tripped, so this is a
      // primary-key lookup and needs no dedicated column. The shape guard is
      // load-bearing: `order.id` is `@db.Uuid`, and a signed-but-hostile body
      // carrying a non-UUID `cartToken` would otherwise make Postgres raise on
      // the cast and abort the whole webhook transaction — a 500 on a delivery we
      // should simply have failed to correlate.
      case "cartToken":
        return UUID_PATTERN.test(reference.id)
          ? this.db.$queryRaw<readonly { readonly id: unknown }[]>`
              SELECT "id" FROM "order" WHERE "id" = ${reference.id}::uuid FOR UPDATE
            `
          : Promise.resolve([]);

      case "checkoutToken":
        return this.db.$queryRaw<readonly { readonly id: unknown }[]>`
          SELECT "id" FROM "order"
          WHERE "providerCheckoutToken" = ${reference.id}
          FOR UPDATE
        `;

      case "providerOrderId":
        return this.db.$queryRaw<readonly { readonly id: unknown }[]>`
          SELECT "id" FROM "order"
          WHERE "providerOrderId" = ${reference.id}
          FOR UPDATE
        `;
    }
  }

  /**
   * Order lines, each carrying the provider variant id checkout needs.
   *
   * `OrderItem.variantId` is a bare nullable uuid with NO Prisma relation to
   * `ProductVariant` — deliberately, so an order line survives the product being
   * purged — so `include` is not available and the mirror is looked up
   * explicitly. One extra query per order, batched with `findMany`/`in` rather
   * than per line, so this stays two round-trips regardless of cart size.
   */
  async findOrderLines(orderId: string): Promise<readonly OrderLineSnapshot[]> {
    const rows = await this.db.orderItem.findMany({
      where: { orderId },
      orderBy: { id: "asc" },
    });

    const variantIds = rows
      .map((row) => row.variantId)
      .filter((id): id is string => id !== null);

    const mirrors =
      variantIds.length === 0
        ? []
        : await this.db.productVariant.findMany({
            where: { id: { in: variantIds } },
            select: { id: true, providerVariantId: true },
          });

    const providerVariantIdByVariantId = new Map(
      mirrors.map((mirror) => [mirror.id, mirror.providerVariantId]),
    );

    return rows.map((row): OrderLineSnapshot => ({
      id: row.id,
      productName: row.productName,
      variantName: row.variantName,
      sku: row.sku,
      imageUrl: row.imageUrl,
      quantity: row.quantity,
      unitPriceGross: toMinor(row.unitPriceGross),
      lineTotalGross: toMinor(row.lineTotalGross),
      // A purged variant (null `variantId`) and an unmirrored one are the same
      // answer to the only question checkout asks: we cannot say what to charge.
      providerVariantId:
        row.variantId === null
          ? null
          : providerVariantIdByVariantId.get(row.variantId) ?? null,
    }));
  }

  async findPaymentByProviderId(
    providerPaymentId: string,
  ): Promise<PaymentSnapshot | null> {
    return this.toPaymentSnapshot(
      await this.db.payment.findUnique({
        where: { providerPaymentId },
      }),
    );
  }

  /**
   * The payment a refund can be issued against: the SUCCEEDED attempt.
   *
   * An order may have several attempts (a declined card, then a good one).
   * Refunding the wrong one is an error the gateway would reject anyway, but
   * selecting correctly here keeps the failure out of the money path entirely.
   */
  async findRefundablePaymentForOrder(orderId: string): Promise<PaymentSnapshot | null> {
    return this.toPaymentSnapshot(
      await this.db.payment.findFirst({
        where: { orderId, status: "SUCCEEDED" },
        orderBy: { createdAt: "desc" },
      }),
    );
  }

  // --- Writes --------------------------------------------------------------

  async recordPaymentAttempt(
    input: RecordPaymentAttemptInput,
  ): Promise<PaymentSnapshot> {
    const created = await this.db.payment.create({
      data: {
        orderId: input.orderId,
        provider: "TAGADA",
        status: input.status,
        amount: input.amount,
        currency: input.currency,
        providerPaymentId: input.providerPaymentId,
      },
    });

    const snapshot = this.toPaymentSnapshot(created);
    if (snapshot === null) {
      throw new Error("Payment row vanished immediately after creation");
    }
    return snapshot;
  }

  /**
   * INSERT ... ON CONFLICT, expressed as a Prisma upsert.
   *
   * One statement, so there is no window between "does a row with this provider
   * payment id exist?" and "create one". The check-then-insert this replaces let
   * two concurrent settlement events for the same `paymentId` both decide to
   * insert; the loser raised P2002 out of the webhook transaction and the
   * controller answered 500 to a delivery whose signature was perfectly valid.
   *
   * `amount` appears in `create` ONLY. On update the row keeps the amount the
   * first settlement event reported — on the PAYMENT_MISMATCH path that figure is
   * the provider's side of the discrepancy an operator reconciles, and silently
   * rewriting it with a later event's number would destroy the evidence.
   * `failureCode` / `failureMessage` are cleared because a settlement supersedes
   * an earlier failed attempt on the same payment id.
   *
   * `orderId` is re-scoped on update, NOT left to `create` only. The upsert is
   * keyed on `providerPaymentId` — which is `@unique` GLOBALLY, so at most one row
   * exists per payment id regardless of order. If TagadaPay ever delivers a
   * settlement for order A carrying a `paymentId` already attached to order B's
   * row, the update branch fires against B's row; without setting `orderId` here
   * that write would flip B's ledger row to SUCCEEDED with A's capture time while
   * `applySettlement` marks order A PAID — money attributed to the wrong order,
   * silently. Writing `input.orderId` re-attributes the single row to the order
   * this settlement actually belongs to. In the ordinary concurrent case (the
   * same settlement delivered as both `payment/succeeded` and `order/paid` for the
   * same order) `input.orderId` equals the existing value, so this is a no-op.
   */
  async upsertSettlementPayment(input: UpsertSettlementPaymentInput): Promise<void> {
    await this.db.payment.upsert({
      where: { providerPaymentId: input.providerPaymentId },
      create: {
        orderId: input.orderId,
        provider: "TAGADA",
        status: input.status,
        amount: input.amount,
        currency: input.currency,
        providerPaymentId: input.providerPaymentId,
        cardBrand: input.cardBrand,
        cardLast4: input.cardLast4,
        capturedAt: input.capturedAt,
      },
      update: {
        orderId: input.orderId,
        status: input.status,
        cardBrand: input.cardBrand,
        cardLast4: input.cardLast4,
        capturedAt: input.capturedAt,
        failureCode: null,
        failureMessage: null,
      },
    });
  }

  async updatePaymentByProviderId(input: UpdatePaymentInput): Promise<void> {
    // updateMany, not update: an event can arrive for an intent we never
    // recorded (e.g. created out-of-band). A zero-count result is a no-op
    // rather than a thrown P2025 that would fail the whole webhook.
    await this.db.payment.updateMany({
      // Scoped to the correlated order as well as the provider payment id: an event
      // correlated to order A must never mutate a payment row that belongs to order B
      // just because it names B's paymentId.
      where: { providerPaymentId: input.providerPaymentId, orderId: input.orderId },
      data: {
        status: input.status,
        providerTransactionId: input.providerTransactionId,
        cardBrand: input.cardBrand,
        cardLast4: input.cardLast4,
        failureCode: input.failureCode,
        failureMessage: input.failureMessage,
        capturedAt: input.capturedAt,
      },
    });
  }

  async linkCheckoutToken(orderId: string, checkoutToken: string): Promise<void> {
    await this.db.order.update({
      where: { id: orderId },
      data: { providerCheckoutToken: checkoutToken },
    });
  }

  /**
   * Backfill Tagada's order id, ONCE.
   *
   * `updateMany` with `providerOrderId: null` in the WHERE makes "never
   * overwrite" a property of the statement rather than of a read-then-write the
   * caller has to remember: a second delivery matches zero rows and is a silent
   * no-op, and two concurrent deliveries cannot both win because the column is
   * `@unique`. A plain `update` would clobber a good handle.
   */
  async linkProviderOrder(orderId: string, providerOrderId: string): Promise<void> {
    await this.db.order.updateMany({
      where: { id: orderId, providerOrderId: null },
      data: { providerOrderId },
    });
  }

  async setOrderStatus(orderId: string, status: OrderStatus): Promise<void> {
    await this.db.order.update({
      where: { id: orderId },
      data: { status, version: { increment: 1 } },
    });
  }

  async markOrderPaid(orderId: string, paidAt: Date): Promise<void> {
    await this.db.order.update({
      where: { id: orderId },
      data: { status: "PAID", paidAt, version: { increment: 1 } },
    });
  }

  async addRefundedTotal(orderId: string, delta: Minor): Promise<void> {
    await this.db.order.update({
      where: { id: orderId },
      data: { refundedTotal: { increment: delta }, version: { increment: 1 } },
    });
  }

  /**
   * The reserved units leave the building.
   *
   * `onHand` AND `reserved` drop together by the reserved quantity — dropping
   * only `onHand` would strand the units reserved forever, a slow leak that
   * shrinks available stock by every unit ever sold. The `onHand >= quantity`
   * guard keeps the non-negative CHECK constraints intact; for a reservation
   * that is still active it always holds, because `reserve` guaranteed
   * `onHand >= reserved >= quantity`. Both counters fall by the same amount, so
   * `reserved <= onHand` is preserved.
   *
   * The SQL deliberately mirrors ProductInventoryService.commitReservation. The
   * duplication is the cost of running it inside the webhook's transaction
   * rather than the service's own; unifying the two belongs with the fulfilment
   * worker (followUps).
   */
  async commitReservationsForOrder(orderId: string): Promise<void> {
    const reservations = await this.db.stockReservation.findMany({
      where: { orderId, releasedAt: null },
      select: { id: true, variantId: true, quantity: true },
    });

    for (const reservation of reservations) {
      const claimed = await this.db.stockReservation.updateMany({
        where: { id: reservation.id, releasedAt: null },
        data: { releasedAt: new Date() },
      });

      // A concurrent release (TTL cron, cancel) already claimed it — skip rather
      // than decrement twice.
      if (claimed.count === 0) {
        continue;
      }

      await this.db.$executeRaw`
        UPDATE "inventory_item"
        SET "onHand"   = "onHand" - ${reservation.quantity},
            "reserved" = GREATEST(0, "reserved" - ${reservation.quantity}),
            "version"  = "version" + 1
        WHERE "variantId" = ${reservation.variantId}::uuid
          AND "onHand" >= ${reservation.quantity}
      `;

      const current = await this.db.inventoryItem.findUnique({
        where: { variantId: reservation.variantId },
        select: { onHand: true },
      });

      await this.db.inventoryLedgerEntry.create({
        data: {
          variantId: reservation.variantId,
          movement: "SALE",
          quantityDelta: -reservation.quantity,
          resultingOnHand: current?.onHand ?? 0,
          orderId,
        },
      });
    }
  }

  async releaseReservationsForOrder(orderId: string): Promise<void> {
    const reservations = await this.db.stockReservation.findMany({
      where: { orderId, releasedAt: null },
      select: { id: true, variantId: true, quantity: true },
    });

    for (const reservation of reservations) {
      const claimed = await this.db.stockReservation.updateMany({
        where: { id: reservation.id, releasedAt: null },
        data: { releasedAt: new Date() },
      });

      if (claimed.count === 0) {
        continue;
      }

      // Floor at zero rather than trusting the stored quantity: an earlier
      // under-count must not drive `reserved` negative and trip the CHECK on an
      // unrelated later write.
      await this.db.$executeRaw`
        UPDATE "inventory_item"
        SET "reserved" = GREATEST(0, "reserved" - ${reservation.quantity}),
            "version"  = "version" + 1
        WHERE "variantId" = ${reservation.variantId}::uuid
      `;

      const current = await this.db.inventoryItem.findUnique({
        where: { variantId: reservation.variantId },
        select: { onHand: true },
      });

      await this.db.inventoryLedgerEntry.create({
        data: {
          variantId: reservation.variantId,
          movement: "RESERVATION_RELEASE",
          quantityDelta: reservation.quantity,
          resultingOnHand: current?.onHand ?? 0,
          orderId,
        },
      });
    }
  }

  async recordRefund(input: RecordRefundInput): Promise<void> {
    await this.db.refund.create({
      data: {
        paymentId: input.paymentId,
        orderId: input.orderId,
        status: input.status,
        reason: input.reason,
        amount: input.amount,
        currency: input.currency,
        providerRefundId: input.providerRefundId,
        note: input.note,
        actorId: input.actorId,
        completedAt: input.status === "SUCCEEDED" ? new Date() : null,
      },
    });
  }

  async recordDispute(input: RecordDisputeInput): Promise<void> {
    await this.db.dispute.upsert({
      where: { providerDisputeId: input.providerDisputeId },
      create: {
        orderId: input.orderId,
        providerDisputeId: input.providerDisputeId,
        status: input.status,
        reason: input.reason,
        amount: input.amount,
        currency: input.currency,
        evidenceDueBy: input.evidenceDueBy,
        closedAt: input.closedAt,
      },
      update: {
        status: input.status,
        evidenceDueBy: input.evidenceDueBy,
        closedAt: input.closedAt,
      },
    });
  }

  async appendOrderEvent(input: {
    readonly orderId: string;
    readonly type: string;
    readonly message: string;
    readonly isInternal: boolean;
  }): Promise<void> {
    await this.db.orderEvent.create({
      data: {
        orderId: input.orderId,
        type: input.type,
        message: input.message,
        isInternal: input.isInternal,
      },
    });
  }

  async enqueue(topic: string, payload: JsonObject): Promise<void> {
    await this.db.outboxMessage.create({
      data: { topic, payload: { ...payload } },
    });
  }

  // --- Catalog mirror ------------------------------------------------------

  async findCatalogProduct(productId: string): Promise<CatalogProductSnapshot | null> {
    const product = await this.db.product.findUnique({
      where: { id: productId },
      include: {
        translations: true,
        variants: { orderBy: { sku: "asc" } },
      },
    });

    if (product === null) {
      return null;
    }

    // Spanish is the store's default locale, so it is the preferred source for
    // the mirrored product name; English is the fallback.
    const translation =
      product.translations.find((entry) => entry.locale === "es") ??
      product.translations[0] ??
      null;

    return {
      id: product.id,
      slug: product.slug,
      name: translation?.name ?? product.slug,
      description: translation?.shortDescription ?? null,
      isPurchasable: product.status === "ACTIVE" && product.deletedAt === null,
      deleted: product.deletedAt !== null,
      providerProductId: product.providerProductId,
      variants: product.variants.map((variant): CatalogVariantSnapshot => ({
        id: variant.id,
        sku: variant.sku,
        displayName: readLocalisedName(variant.name),
        currency: variant.currency,
        priceGross: toMinor(variant.priceGross),
        isActive: variant.isActive,
        deleted: variant.deletedAt !== null,
        providerVariantId: variant.providerVariantId,
      })),
    };
  }

  async linkProviderProduct(productId: string, providerProductId: string): Promise<void> {
    await this.db.product.update({
      where: { id: productId },
      data: { providerProductId },
    });
  }

  async linkProviderVariant(variantId: string, providerVariantId: string): Promise<void> {
    await this.db.productVariant.update({
      where: { id: variantId },
      data: { providerVariantId, version: { increment: 1 } },
    });
  }

  // --- Mapping -------------------------------------------------------------

  private toOrderSnapshot(
    row: {
      id: string;
      orderNumber: string;
      status: OrderStatus;
      email: string;
      locale: "es" | "en";
      currency: string;
      grandTotal: number;
      discountTotal: number;
      shippingTotal: number;
      taxTotal: number;
      refundedTotal: number;
      providerCheckoutToken: string | null;
      providerOrderId: string | null;
    } | null,
  ): OrderSnapshot | null {
    if (row === null) {
      return null;
    }

    return {
      id: row.id,
      orderNumber: row.orderNumber,
      status: row.status,
      email: row.email,
      locale: row.locale,
      currency: row.currency,
      grandTotal: toMinor(row.grandTotal),
      discountTotal: toMinor(row.discountTotal),
      shippingTotal: toMinor(row.shippingTotal),
      taxTotal: toMinor(row.taxTotal),
      refundedTotal: toMinor(row.refundedTotal),
      providerCheckoutToken: row.providerCheckoutToken,
      providerOrderId: row.providerOrderId,
    };
  }

  private toPaymentSnapshot(
    row: {
      id: string;
      orderId: string;
      status: PaymentSnapshot["status"];
      amount: number;
      currency: string;
      providerPaymentId: string | null;
      providerTransactionId: string | null;
    } | null,
  ): PaymentSnapshot | null {
    if (row === null) {
      return null;
    }

    const currency: CurrencyCode = row.currency;

    return {
      id: row.id,
      orderId: row.orderId,
      status: row.status,
      amount: toMinor(row.amount),
      currency,
      providerPaymentId: row.providerPaymentId,
      providerTransactionId: row.providerTransactionId,
    };
  }
}

@Injectable()
export class PrismaPaymentsRepository
  extends PrismaPaymentsWriter
  implements PaymentsRepository
{
  constructor(private readonly prisma: PrismaService) {
    super(prisma);
  }

  async runOnceForEvent(
    event: {
      readonly id: string;
      readonly type: string;
      readonly derived: boolean;
    },
    apply: (tx: PaymentsWriter) => Promise<void>,
  ): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx) => {
        // The dedupe INSERT and the state change share one transaction. Note
        // the try/catch is scoped to THIS statement only: a P2002 raised by
        // `apply` (say, a duplicate refund) is a real error and must not be
        // silently reported as "already processed".
        try {
          // `derived` is persisted, not merely accepted: it is the only record
          // of whether the weak synthesised-id fallback (§7) is live in
          // production, and the audit query that answers that is worthless if
          // the column is always default-false.
          await tx.providerEvent.create({
            data: { id: event.id, type: event.type, derived: event.derived },
          });
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw new DuplicateProviderEventError();
          }
          throw error;
        }

        await apply(new PrismaPaymentsWriter(tx));
      });

      return true;
    } catch (error) {
      if (error instanceof DuplicateProviderEventError) {
        return false;
      }
      throw error;
    }
  }

  async runInTransaction<T>(apply: (tx: PaymentsWriter) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => apply(new PrismaPaymentsWriter(tx)));
  }
}
