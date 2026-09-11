import { Injectable } from "@nestjs/common";
import { ProductStatus } from "@nexum/db";
import { toMinor } from "@nexum/money";
import { z } from "zod";

import { PrismaService } from "../prisma/prisma.service";
import type {
  CartRecord,
  CartRepository,
  CreateCartInput,
  SetItemQuantityInput,
  VariantSnapshot,
} from "./cart.repository";

/**
 * Prisma implementation of CartRepository.
 *
 * Deliberately thin: it translates rows to the module's own records and does
 * nothing else. All money and ownership logic lives in CartService, where it is
 * unit-testable without a database. This class is covered by the integration
 * suite in apps/api-e2e against a real Postgres (see followUps).
 *
 * The one piece of real judgement here is `loadVariants`, which decides
 * purchasability and available stock in ONE place so the service can never
 * assemble those facts differently at two call sites.
 */

/**
 * Locale used for the display name on a cart line when the caller names none.
 *
 * The store's default is Spanish (next-intl serves `es` at `/`). This used to be
 * the ONLY locale the cart could ever produce — pinned here with no request-level
 * override — so an English shopper's basket read "Creatina Monohidrato". The
 * cart routes now accept `?locale=`, and this constant is what an unlabelled
 * caller still gets, which is the documented default rather than a silent
 * assumption.
 */
const DEFAULT_DISPLAY_LOCALE = "es";

/** Per-locale JSON blobs (`variant.name`) are external data — parsed, not cast. */
const localisedTextSchema = z.record(z.string(), z.string());

@Injectable()
export class PrismaCartRepository implements CartRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByTokenHash(tokenHash: string): Promise<CartRecord | null> {
    const cart = await this.prisma.cart.findUnique({
      where: { tokenHash },
      include: { items: { orderBy: { createdAt: "asc" } } },
    });
    return cart === null ? null : toCartRecord(cart);
  }

  async findByCustomerId(customerId: string): Promise<CartRecord | null> {
    // `findFirst`, not `findUnique`: `cart.customerId` is indexed but not
    // unique in the schema, so a customer could in principle hold more than one
    // row. The most recently touched one is the live cart.
    const cart = await this.prisma.cart.findFirst({
      where: { customerId },
      orderBy: { updatedAt: "desc" },
      include: { items: { orderBy: { createdAt: "asc" } } },
    });
    return cart === null ? null : toCartRecord(cart);
  }

  async findById(cartId: string): Promise<CartRecord | null> {
    const cart = await this.prisma.cart.findUnique({
      where: { id: cartId },
      include: { items: { orderBy: { createdAt: "asc" } } },
    });
    return cart === null ? null : toCartRecord(cart);
  }

  async create(input: CreateCartInput): Promise<CartRecord> {
    const cart = await this.prisma.cart.create({
      data: {
        tokenHash: input.tokenHash,
        customerId: input.customerId,
        currency: input.currency,
        expiresAt: input.expiresAt,
      },
      include: { items: true },
    });
    return toCartRecord(cart);
  }

  /**
   * Upsert on the unique `(cartId, variantId)`.
   *
   * The uniqueness is enforced by the DATABASE, so two concurrent adds of the
   * same variant cannot produce duplicate lines — a check-then-insert in
   * application code would race exactly there.
   */
  async setItemQuantity(input: SetItemQuantityInput): Promise<void> {
    await this.prisma.cartItem.upsert({
      where: {
        cartId_variantId: { cartId: input.cartId, variantId: input.variantId },
      },
      create: {
        cartId: input.cartId,
        variantId: input.variantId,
        quantity: input.quantity,
        unitPriceGross: input.unitPriceGross,
        currency: input.currency,
      },
      update: {
        quantity: input.quantity,
        // Re-snapshot the price on every write so "price changed since you
        // added it" is measured from the last time the customer actually saw it.
        unitPriceGross: input.unitPriceGross,
        currency: input.currency,
      },
    });
  }

  /**
   * Scoped by cartId as well as item id.
   *
   * CartService has already proven the caller owns this cart, so this is
   * belt-and-braces — but it is the cheap kind: a `deleteMany` with both keys
   * cannot delete another cart's line even if a future caller reaches this
   * method without the service's checks.
   */
  async removeItem(cartId: string, itemId: string): Promise<void> {
    await this.prisma.cartItem.deleteMany({ where: { id: itemId, cartId } });
  }

  async removeAllItems(cartId: string): Promise<void> {
    await this.prisma.cartItem.deleteMany({ where: { cartId } });
  }

  async touch(cartId: string, expiresAt: Date): Promise<void> {
    await this.prisma.cart.update({ where: { id: cartId }, data: { expiresAt } });
  }

  async setDiscountCode(cartId: string, code: string | null): Promise<void> {
    await this.prisma.cart.update({ where: { id: cartId }, data: { discountCode: code } });
  }

  async assignCustomer(cartId: string, customerId: string): Promise<void> {
    await this.prisma.cart.update({ where: { id: cartId }, data: { customerId } });
  }

  async deleteCart(cartId: string): Promise<void> {
    await this.prisma.cart.delete({ where: { id: cartId } });
  }

  async deleteExpired(now: Date): Promise<number> {
    // Items cascade on cart delete (schema: onDelete: Cascade), so this is one
    // statement rather than a two-phase cleanup that can half-fail.
    const result = await this.prisma.cart.deleteMany({
      where: { expiresAt: { lte: now } },
    });
    return result.count;
  }

  async loadVariants(
    variantIds: readonly string[],
    locale: string = DEFAULT_DISPLAY_LOCALE,
  ): Promise<ReadonlyMap<string, VariantSnapshot>> {
    if (variantIds.length === 0) {
      // `IN ()` is a needless round trip, and an empty cart is the common case
      // on a first page view.
      return new Map<string, VariantSnapshot>();
    }

    const variants = await this.prisma.productVariant.findMany({
      where: { id: { in: [...new Set(variantIds)] } },
      include: {
        inventory: true,
        priceTiers: { orderBy: { minQuantity: "asc" } },
        product: {
          include: {
            translations: true,
            media: { orderBy: { sortOrder: "asc" }, take: 1 },
          },
        },
      },
    });

    const snapshots = new Map<string, VariantSnapshot>();

    for (const variant of variants) {
      const { product, inventory } = variant;

      // Requested locale first, then ANY translation. Falling back to the slug
      // is the last resort only — a line reading "creatine-monohydrate" is
      // strictly worse than the same product named in the other language.
      const translation =
        product.translations.find((entry) => entry.locale === locale) ??
        product.translations.find(
          (entry) => entry.locale === DEFAULT_DISPLAY_LOCALE,
        ) ??
        product.translations[0];

      snapshots.set(variant.id, {
        variantId: variant.id,
        productId: product.id,
        productSlug: product.slug,
        name: translation?.name ?? product.slug,
        variantName:
          pickLocalisedText(variant.name, locale) ??
          pickLocalisedText(variant.name, DEFAULT_DISPLAY_LOCALE),
        sku: variant.sku,
        imageUrl: toDisplayableUrl(product.media[0]?.url),
        currency: variant.currency,
        priceGross: variant.priceGross,
        priceTiers: variant.priceTiers.map((tier) => ({
          minQuantity: tier.minQuantity,
          // Branded here, once, rather than at each pricing call site.
          unitPriceGross: toMinor(tier.unitPriceGross),
        })),
        taxRateBps: variant.taxRateBps,
        weightGrams: variant.weightGrams,
        isPurchasable:
          variant.isActive &&
          variant.deletedAt === null &&
          product.deletedAt === null &&
          product.status === ProductStatus.ACTIVE,
        // FAIL CLOSED. No inventory row means an unfinished product setup, and
        // treating unknown stock as unlimited is how a new SKU oversells on its
        // first day.
        availableQuantity:
          inventory === null
            ? 0
            : Math.max(0, inventory.onHand - inventory.reserved),
        allowBackorder: inventory?.allowBackorder ?? false,
        restrictedCountries: product.restrictedCountries,
      });
    }

    return snapshots;
  }
}

interface CartRowLike {
  readonly id: string;
  readonly customerId: string | null;
  readonly currency: string;
  readonly discountCode: string | null;
  readonly expiresAt: Date;
  readonly updatedAt: Date;
  readonly items: readonly {
    readonly id: string;
    readonly variantId: string;
    readonly quantity: number;
    readonly unitPriceGross: number;
    readonly currency: string;
  }[];
}

/**
 * Row to record.
 *
 * Structural (not `Prisma.CartGetPayload`) so the mapping is checked against the
 * shape the module actually needs. If a column is renamed or its type changes,
 * this fails to compile here rather than silently flowing a wrong value into the
 * money path.
 */
function toCartRecord(row: CartRowLike): CartRecord {
  return {
    id: row.id,
    customerId: row.customerId,
    currency: row.currency,
    discountCode: row.discountCode,
    expiresAt: row.expiresAt,
    updatedAt: row.updatedAt,
    items: row.items.map((item) => ({
      id: item.id,
      variantId: item.variantId,
      quantity: item.quantity,
      unitPriceGross: item.unitPriceGross,
      currency: item.currency,
    })),
  };
}

/** Parse a per-locale JSON column without ever casting it. */
function pickLocalisedText(value: unknown, locale: string): string | null {
  const parsed = localisedTextSchema.safeParse(value);
  if (!parsed.success) {
    return null;
  }
  return parsed.data[locale] ?? null;
}

/**
 * Only emit a URL that is actually a URL.
 *
 * `cartItemSchema.imageUrl` is `z.string().url().nullable()`, so a malformed
 * stored value would fail validation for the whole cart at the contract
 * boundary. Degrading to `null` loses a thumbnail; passing it through loses the
 * customer's basket.
 */
function toDisplayableUrl(value: string | undefined): string | null {
  if (value === undefined) {
    return null;
  }
  return z.string().url().safeParse(value).success ? value : null;
}
