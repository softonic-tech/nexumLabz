import "reflect-metadata";
import { loadServerConfig, resetServerConfigCache, type ServerEnv } from "@nexum/config";
import { toMinor } from "@nexum/contracts";
import { createLogger } from "@nexum/observability";
import type Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { startCheckoutSchema } from "./dto/payments.dto";
import { TransitionTableOrderState } from "./order-state.port";
import {
  CheckoutTotalMismatchError,
  NoRefundablePaymentError,
  OrderNotFoundError,
  OrderNotPayableError,
  OrderNotRefundableError,
  RefundAmountInvalidError,
  RefundExceedsRefundableError,
} from "./payments.errors";
import { PaymentsService } from "./payments.service";
import {
  FakePaymentsRepository,
  FakeStripeGateway,
  orderLine,
  orderSnapshot,
  paymentSnapshot,
} from "./testing/payments.fakes";

const TEST_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://nexum:nexum@localhost:5432/nexum",
  DIRECT_DATABASE_URL: "postgresql://nexum:nexum@localhost:5432/nexum",
  JWT_ACCESS_SECRET: "a".repeat(32),
  STRIPE_SECRET_KEY: "sk_test_abc",
  STRIPE_WEBHOOK_SECRET: "whsec_abc",
  STRIPE_API_VERSION: "2025-08-27.basil",
  EMAIL_TRANSPORT: "smtp",
  SMTP_URL: "smtp://localhost:1025",
  EMAIL_FROM: "no-reply@example.com",
  S3_ENDPOINT: "http://localhost:9000",
  S3_BUCKET: "nexum-media",
  S3_ACCESS_KEY_ID: "key",
  S3_SECRET_ACCESS_KEY: "secret",
  CORS_ALLOWED_ORIGINS: "http://localhost:3000",
  STOREFRONT_URL: "http://localhost:3000",
  DASHBOARD_URL: "http://localhost:3001",
  REVALIDATE_SIGNING_SECRET: "b".repeat(32),
};

/**
 * Stripe types `metadata` as `Emptyable<MetadataParam>` — i.e.
 * `null | "" | MetadataParam`, where the null and empty-string members are its
 * "clear all metadata" sentinels. Narrowing that union is the honest way to
 * read a key from it; indexing the raw union would be an implicit `any`.
 */
function metadataValue(
  metadata: Stripe.Emptyable<Stripe.MetadataParam> | undefined,
  key: string,
): string | number | null | undefined {
  if (metadata === undefined || metadata === null || metadata === "") {
    return undefined;
  }
  return metadata[key];
}

let savedEnv: NodeJS.ProcessEnv;
let repository: FakePaymentsRepository;
let stripe: FakeStripeGateway;
let service: PaymentsService;
let config: ServerEnv;

beforeEach(() => {
  savedEnv = process.env;
  process.env = { ...TEST_ENV };
  resetServerConfigCache();
  config = loadServerConfig();

  repository = new FakePaymentsRepository();
  stripe = new FakeStripeGateway("whsec_test");
  service = new PaymentsService(
    repository,
    stripe,
    new TransitionTableOrderState(),
    config,
    createLogger({ level: "silent", nodeEnv: "test", serviceName: "api" }),
  );
});

afterEach(() => {
  process.env = savedEnv;
  resetServerConfigCache();
});

// ---------------------------------------------------------------------------
// The rule: the client never supplies an amount.
// ---------------------------------------------------------------------------

describe("checkout request contract", () => {
  it("has no field through which a caller could propose an amount", () => {
    // Pins the contract itself, not just the handler. If someone later adds an
    // `amount` to this schema, this test fails and they have to justify it.
    const withAmount = startCheckoutSchema.safeParse({
      orderId: "11111111-1111-4111-8111-111111111111",
      amount: 1,
    });

    expect(withAmount.success).toBe(false);
  });

  it("accepts a bare order id", () => {
    const result = startCheckoutSchema.safeParse({
      orderId: "11111111-1111-4111-8111-111111111111",
    });

    expect(result.success).toBe(true);
  });
});

describe("PaymentsService.startCheckout", () => {
  it("charges the total stored on the order, in integer minor units", async () => {
    const order = orderSnapshot({ grandTotal: toMinor(9998) });
    repository.seedOrder(order, [
      orderLine({ quantity: 2, unitPriceGross: toMinor(4999) }),
    ]);

    await service.startCheckout(order.id);

    const call = stripe.checkoutSessions[0];
    expect(call).toBeDefined();

    const lineItems = call?.params.line_items ?? [];
    expect(lineItems).toHaveLength(1);

    // 4999 cents, NOT 49.99. A float here is a rounding bug waiting to happen
    // and Stripe would reject it outright.
    expect(lineItems[0]?.price_data?.unit_amount).toBe(4999);
    expect(Number.isInteger(lineItems[0]?.price_data?.unit_amount)).toBe(true);
    expect(lineItems[0]?.quantity).toBe(2);
  });

  it("refuses to charge when the order's lines disagree with its stored total", async () => {
    // The order says 4999 but its lines sum to 3000. Picking either number is
    // wrong: one overcharges the customer, the other under-bills against an
    // invoice we already stored. So we refuse and touch no card.
    const order = orderSnapshot({ grandTotal: toMinor(4999) });
    repository.seedOrder(order, [
      orderLine({ quantity: 1, unitPriceGross: toMinor(3000) }),
    ]);

    await expect(service.startCheckout(order.id)).rejects.toThrow(
      CheckoutTotalMismatchError,
    );

    expect(stripe.checkoutSessions).toHaveLength(0);
  });

  it("includes shipping in what Stripe charges", async () => {
    const order = orderSnapshot({
      grandTotal: toMinor(5499),
      shippingTotal: toMinor(500),
    });
    repository.seedOrder(order, [
      orderLine({ quantity: 1, unitPriceGross: toMinor(4999) }),
    ]);

    await service.startCheckout(order.id);

    const lineItems = stripe.checkoutSessions[0]?.params.line_items ?? [];
    expect(lineItems).toHaveLength(2);
    expect(lineItems[1]?.price_data?.unit_amount).toBe(500);
  });

  it("expresses an order-level discount as a one-off coupon", async () => {
    const order = orderSnapshot({
      grandTotal: toMinor(3999),
      discountTotal: toMinor(1000),
    });
    repository.seedOrder(order, [
      orderLine({ quantity: 1, unitPriceGross: toMinor(4999) }),
    ]);

    await service.startCheckout(order.id);

    expect(stripe.couponCalls[0]?.params.amount_off).toBe(1000);
    expect(stripe.checkoutSessions[0]?.params.discounts).toHaveLength(1);
  });

  it("moves the order to AWAITING_PAYMENT and records the attempt", async () => {
    const order = orderSnapshot();
    repository.seedOrder(order, [orderLine()]);

    const result = await service.startCheckout(order.id);

    expect(result.orderNumber).toBe(order.orderNumber);
    expect(result.checkoutUrl).toContain("checkout.stripe.com");
    expect(repository.orders.get(order.id)?.status).toBe("AWAITING_PAYMENT");

    const attempt = repository.payments[0];
    expect(attempt?.amount).toBe(order.grandTotal);
    expect(attempt?.status).toBe("REQUIRES_PAYMENT_METHOD");
  });

  it("sends the browser to a processing screen, never a success page", async () => {
    const order = orderSnapshot();
    repository.seedOrder(order, [orderLine()]);

    await service.startCheckout(order.id);

    // An order becomes PAID only via webhook; a success redirect is forgeable.
    expect(stripe.checkoutSessions[0]?.params.success_url).toContain("processing");
  });

  it("does not add tax on top of already tax-inclusive prices", async () => {
    const order = orderSnapshot();
    repository.seedOrder(order, [orderLine()]);

    await service.startCheckout(order.id);

    expect(stripe.checkoutSessions[0]?.params.automatic_tax?.enabled).toBe(false);
  });

  it("rejects a checkout for an order that is already paid", async () => {
    const order = orderSnapshot({ status: "PAID" });
    repository.seedOrder(order, [orderLine()]);

    await expect(service.startCheckout(order.id)).rejects.toThrow(
      OrderNotPayableError,
    );
    expect(stripe.checkoutSessions).toHaveLength(0);
  });

  it("404s on an unknown order", async () => {
    await expect(
      service.startCheckout("99999999-9999-4999-8999-999999999999"),
    ).rejects.toThrow(OrderNotFoundError);
  });
});

// ---------------------------------------------------------------------------
// Refunds — the ceiling is the security boundary.
// ---------------------------------------------------------------------------

describe("PaymentsService.refundOrder", () => {
  function seedPaidOrder(refundedTotal = 0): ReturnType<typeof orderSnapshot> {
    const order = orderSnapshot({
      status: refundedTotal > 0 ? "PARTIALLY_REFUNDED" : "PAID",
      grandTotal: toMinor(4999),
      refundedTotal: toMinor(refundedTotal),
    });
    repository.seedOrder(order, [orderLine()]);
    repository.seedPayment(paymentSnapshot({ orderId: order.id }));
    return order;
  }

  it("refunds the whole remaining balance when no amount is given", async () => {
    const order = seedPaidOrder();

    const result = await service.refundOrder(
      order.id,
      { reason: "REQUESTED_BY_CUSTOMER", restockVariantIds: [] },
      "actor-1",
    );

    expect(result.amount).toBe(4999);
    expect(result.remainingRefundable).toBe(0);
    expect(stripe.refundCalls[0]?.params.amount).toBe(4999);
    expect(repository.orders.get(order.id)?.status).toBe("REFUNDED");
  });

  it("marks a partial refund PARTIALLY_REFUNDED and reports what is left", async () => {
    const order = seedPaidOrder();

    const result = await service.refundOrder(
      order.id,
      { amount: toMinor(2000), reason: "DAMAGED", restockVariantIds: [] },
      "actor-1",
    );

    expect(result.amount).toBe(2000);
    expect(result.remainingRefundable).toBe(2999);
    expect(repository.orders.get(order.id)?.status).toBe("PARTIALLY_REFUNDED");
    expect(repository.orders.get(order.id)?.refundedTotal).toBe(2000);
  });

  it("REJECTS an amount above the remaining balance and never calls Stripe", async () => {
    const order = seedPaidOrder();

    await expect(
      service.refundOrder(
        order.id,
        { amount: toMinor(50_000), reason: "OTHER", restockVariantIds: [] },
        "actor-1",
      ),
    ).rejects.toThrow(RefundExceedsRefundableError);

    // The assertion that matters: no money moved. A validation error that still
    // reached Stripe first would be worthless.
    expect(stripe.refundCalls).toHaveLength(0);
    expect(repository.orders.get(order.id)?.refundedTotal).toBe(0);
  });

  it("recomputes the ceiling from what has ALREADY been refunded", async () => {
    // 4999 total, 4000 already refunded => only 999 remains. A caller asking
    // for 2000 is refused even though 2000 < grandTotal.
    const order = seedPaidOrder(4000);

    await expect(
      service.refundOrder(
        order.id,
        { amount: toMinor(2000), reason: "OTHER", restockVariantIds: [] },
        "actor-1",
      ),
    ).rejects.toThrow(RefundExceedsRefundableError);

    expect(stripe.refundCalls).toHaveLength(0);
  });

  it("allows exactly the remaining balance", async () => {
    const order = seedPaidOrder(4000);

    const result = await service.refundOrder(
      order.id,
      { amount: toMinor(999), reason: "OTHER", restockVariantIds: [] },
      "actor-1",
    );

    expect(result.amount).toBe(999);
    expect(result.remainingRefundable).toBe(0);
    expect(repository.orders.get(order.id)?.status).toBe("REFUNDED");
  });

  it("rejects a zero or negative refund", async () => {
    const order = seedPaidOrder(4999);

    await expect(
      service.refundOrder(
        order.id,
        { amount: toMinor(0), reason: "OTHER", restockVariantIds: [] },
        null,
      ),
    ).rejects.toThrow(RefundAmountInvalidError);
  });

  it("refuses to refund an order that never paid", async () => {
    const order = orderSnapshot({ status: "PENDING" });
    repository.seedOrder(order, [orderLine()]);

    await expect(
      service.refundOrder(
        order.id,
        { reason: "OTHER", restockVariantIds: [] },
        null,
      ),
    ).rejects.toThrow(OrderNotRefundableError);
  });

  it("refuses when there is no succeeded payment to refund against", async () => {
    const order = orderSnapshot({ status: "PAID" });
    repository.seedOrder(order, [orderLine()]);
    repository.seedPayment(
      paymentSnapshot({ orderId: order.id, status: "FAILED" }),
    );

    await expect(
      service.refundOrder(
        order.id,
        { reason: "OTHER", restockVariantIds: [] },
        null,
      ),
    ).rejects.toThrow(NoRefundablePaymentError);
  });

  it("queues the refund email instead of sending it inline", async () => {
    const order = seedPaidOrder();

    await service.refundOrder(
      order.id,
      { reason: "WITHDRAWAL_RIGHT", restockVariantIds: [] },
      "actor-1",
    );

    const email = repository.outbox.find((entry) => entry.topic === "email");
    expect(email?.payload["templateKey"]).toBe("refund-confirmation");
    expect(email?.payload["locale"]).toBe("es");
  });

  it("maps our richer reason down to Stripe's, preserving ours in metadata", async () => {
    const order = seedPaidOrder();

    await service.refundOrder(
      order.id,
      { reason: "WITHDRAWAL_RIGHT", restockVariantIds: [] },
      "actor-1",
    );

    const call = stripe.refundCalls[0];
    // Stripe accepts only three reasons; WITHDRAWAL_RIGHT is not one of them.
    expect(call?.params.reason).toBe("requested_by_customer");
    expect(metadataValue(call?.params.metadata, "nexumReason")).toBe(
      "WITHDRAWAL_RIGHT",
    );
  });

  it("uses a stable idempotency key for a retry of the same refund", async () => {
    const first = seedPaidOrder();
    const keyA = await captureRefundKey(first.id, 1000);

    // A fresh world in the same state must produce the same key, so Stripe
    // collapses a retry rather than refunding twice.
    repository = new FakePaymentsRepository();
    stripe = new FakeStripeGateway("whsec_test");
    service = new PaymentsService(
      repository,
      stripe,
      new TransitionTableOrderState(),
      config,
      createLogger({ level: "silent", nodeEnv: "test", serviceName: "api" }),
    );

    const second = seedPaidOrder();
    const keyB = await captureRefundKey(second.id, 1000);

    expect(keyA).toBe(keyB);
  });

  it("uses a DIFFERENT key for a second, deliberate refund of the same amount", async () => {
    const order = seedPaidOrder();

    await service.refundOrder(
      order.id,
      { amount: toMinor(1000), reason: "OTHER", restockVariantIds: [] },
      null,
    );
    await service.refundOrder(
      order.id,
      { amount: toMinor(1000), reason: "OTHER", restockVariantIds: [] },
      null,
    );

    // Two genuine €10 refunds must BOTH go through. The key includes the
    // balance before each one, so they differ.
    expect(stripe.refundCalls).toHaveLength(2);
    expect(stripe.refundCalls[0]?.options.idempotencyKey).not.toBe(
      stripe.refundCalls[1]?.options.idempotencyKey,
    );
    expect(repository.orders.get(order.id)?.refundedTotal).toBe(2000);
  });

  async function captureRefundKey(orderId: string, amount: number): Promise<string> {
    await service.refundOrder(
      orderId,
      { amount: toMinor(amount), reason: "OTHER", restockVariantIds: [] },
      null,
    );
    return stripe.refundCalls[0]?.options.idempotencyKey ?? "";
  }
});
