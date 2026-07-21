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
  RecordRefundInput,
  StripeOrderReference,
  UpdatePaymentInput,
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

/** Internal sentinel: a duplicate Stripe event, distinguished from any other P2002. */
class DuplicateStripeEventError extends Error {
  constructor() {
    super("Stripe event already processed");
    this.name = "DuplicateStripeEventError";
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
  );
}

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

  async findOrderByStripeReference(
    reference: StripeOrderReference,
  ): Promise<OrderSnapshot | null> {
    switch (reference.kind) {
      case "orderId":
        return this.findOrderById(reference.id);

      case "checkoutSession":
        return this.toOrderSnapshot(
          await this.db.order.findUnique({
            where: { stripeCheckoutSessionId: reference.id },
          }),
        );

      case "paymentIntent": {
        const payment = await this.db.payment.findUnique({
          where: { stripePaymentIntentId: reference.id },
          select: { orderId: true },
        });
        return payment === null ? null : this.findOrderById(payment.orderId);
      }

      case "charge": {
        const payment = await this.db.payment.findUnique({
          where: { stripeChargeId: reference.id },
          select: { orderId: true },
        });
        return payment === null ? null : this.findOrderById(payment.orderId);
      }
    }
  }

  async findOrderLines(orderId: string): Promise<readonly OrderLineSnapshot[]> {
    const rows = await this.db.orderItem.findMany({
      where: { orderId },
      orderBy: { id: "asc" },
    });

    return rows.map((row): OrderLineSnapshot => ({
      id: row.id,
      productName: row.productName,
      variantName: row.variantName,
      sku: row.sku,
      imageUrl: row.imageUrl,
      quantity: row.quantity,
      unitPriceGross: toMinor(row.unitPriceGross),
      lineTotalGross: toMinor(row.lineTotalGross),
    }));
  }

  async findPaymentByIntentId(
    paymentIntentId: string,
  ): Promise<PaymentSnapshot | null> {
    return this.toPaymentSnapshot(
      await this.db.payment.findUnique({
        where: { stripePaymentIntentId: paymentIntentId },
      }),
    );
  }

  /**
   * The payment a refund can be issued against: the SUCCEEDED attempt.
   *
   * An order may have several attempts (a declined card, then a good one).
   * Refunding the wrong one is an error Stripe would reject anyway, but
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
        provider: "STRIPE",
        status: input.status,
        amount: input.amount,
        currency: input.currency,
        stripePaymentIntentId: input.stripePaymentIntentId,
      },
    });

    const snapshot = this.toPaymentSnapshot(created);
    if (snapshot === null) {
      throw new Error("Payment row vanished immediately after creation");
    }
    return snapshot;
  }

  async updatePaymentByIntentId(input: UpdatePaymentInput): Promise<void> {
    // updateMany, not update: an event can arrive for an intent we never
    // recorded (e.g. created out-of-band). A zero-count result is a no-op
    // rather than a thrown P2025 that would fail the whole webhook.
    await this.db.payment.updateMany({
      where: { stripePaymentIntentId: input.stripePaymentIntentId },
      data: {
        status: input.status,
        stripeChargeId: input.stripeChargeId,
        cardBrand: input.cardBrand,
        cardLast4: input.cardLast4,
        failureCode: input.failureCode,
        failureMessage: input.failureMessage,
        capturedAt: input.capturedAt,
      },
    });
  }

  async linkCheckoutSession(orderId: string, checkoutSessionId: string): Promise<void> {
    await this.db.order.update({
      where: { id: orderId },
      data: { stripeCheckoutSessionId: checkoutSessionId },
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
        stripeRefundId: input.stripeRefundId,
        note: input.note,
        actorId: input.actorId,
        completedAt: input.status === "SUCCEEDED" ? new Date() : null,
      },
    });
  }

  async recordDispute(input: RecordDisputeInput): Promise<void> {
    await this.db.dispute.upsert({
      where: { stripeDisputeId: input.stripeDisputeId },
      create: {
        orderId: input.orderId,
        stripeDisputeId: input.stripeDisputeId,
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
    // the Stripe product name; English is the fallback.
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
      stripeProductId: product.stripeProductId,
      variants: product.variants.map((variant): CatalogVariantSnapshot => ({
        id: variant.id,
        sku: variant.sku,
        displayName: readLocalisedName(variant.name),
        currency: variant.currency,
        priceGross: toMinor(variant.priceGross),
        isActive: variant.isActive,
        deleted: variant.deletedAt !== null,
        stripePriceId: variant.stripePriceId,
      })),
    };
  }

  async linkStripeProduct(productId: string, stripeProductId: string): Promise<void> {
    await this.db.product.update({
      where: { id: productId },
      data: { stripeProductId },
    });
  }

  async linkStripePrice(variantId: string, stripePriceId: string): Promise<void> {
    await this.db.productVariant.update({
      where: { id: variantId },
      data: { stripePriceId, version: { increment: 1 } },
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
      stripeCheckoutSessionId: string | null;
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
      stripeCheckoutSessionId: row.stripeCheckoutSessionId,
    };
  }

  private toPaymentSnapshot(
    row: {
      id: string;
      orderId: string;
      status: PaymentSnapshot["status"];
      amount: number;
      currency: string;
      stripePaymentIntentId: string | null;
      stripeChargeId: string | null;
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
      stripePaymentIntentId: row.stripePaymentIntentId,
      stripeChargeId: row.stripeChargeId,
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
    event: { readonly id: string; readonly type: string },
    apply: (tx: PaymentsWriter) => Promise<void>,
  ): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx) => {
        // The dedupe INSERT and the state change share one transaction. Note
        // the try/catch is scoped to THIS statement only: a P2002 raised by
        // `apply` (say, a duplicate refund) is a real error and must not be
        // silently reported as "already processed".
        try {
          await tx.stripeEvent.create({ data: { id: event.id, type: event.type } });
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw new DuplicateStripeEventError();
          }
          throw error;
        }

        await apply(new PrismaPaymentsWriter(tx));
      });

      return true;
    } catch (error) {
      if (error instanceof DuplicateStripeEventError) {
        return false;
      }
      throw error;
    }
  }

  async runInTransaction<T>(apply: (tx: PaymentsWriter) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => apply(new PrismaPaymentsWriter(tx)));
  }
}
