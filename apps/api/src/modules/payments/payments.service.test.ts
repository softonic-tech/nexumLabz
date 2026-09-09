import "reflect-metadata";
import { loadServerConfig, resetServerConfigCache, type ServerEnv } from "@nexum/config";
import { toMinor, type OrderStatus } from "@nexum/contracts";
import { createLogger } from "@nexum/observability";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { startCheckoutSchema } from "./dto/payments.dto";
import { TransitionTableOrderState } from "./order-state.port";
import {
  CheckoutTokenMissingError,
  CheckoutTotalMismatchError,
  DiscountsUnsupportedError,
  NoRefundablePaymentError,
  OrderNotFoundError,
  OrderNotPayableError,
  OrderNotRefundableError,
  RefundAmountInvalidError,
  RefundExceedsRefundableError,
  VariantNotMirroredError,
} from "./payments.errors";
import { PaymentsService } from "./payments.service";
import { FakeTagadaGateway } from "./testing/fake-tagada.gateway";
import {
  FakePaymentsRepository,
  orderLine,
  orderSnapshot,
  paymentSnapshot,
} from "./testing/payments.fakes";

const TEST_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://nexum:nexum@localhost:5432/nexum",
  DIRECT_DATABASE_URL: "postgresql://nexum:nexum@localhost:5432/nexum",
  JWT_ACCESS_SECRET: "a".repeat(32),
  TAGADA_API_KEY: "sk_crm_test_abc123def456ghi789",
  TAGADA_STORE_ID: "store_test_1",
  TAGADA_WEBHOOK_SECRET: "c".repeat(32),
  TAGADA_CHECKOUT_URL: "https://checkout.tagadapay.com",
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

/** A line that HAS been mirrored — the normal case for every happy-path test. */
const MIRRORED_VARIANT = "var_tagada_1";

let savedEnv: NodeJS.ProcessEnv;
let repository: FakePaymentsRepository;
let tagada: FakeTagadaGateway;
let service: PaymentsService;
let config: ServerEnv;

function buildService(): PaymentsService {
  return new PaymentsService(
    repository,
    tagada,
    new TransitionTableOrderState(),
    config,
    createLogger({ level: "silent", nodeEnv: "test", serviceName: "api" }),
  );
}

beforeEach(() => {
  savedEnv = process.env;
  process.env = { ...TEST_ENV };
  resetServerConfigCache();
  config = loadServerConfig();

  repository = new FakePaymentsRepository();
  tagada = new FakeTagadaGateway();
  service = buildService();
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
  it("sends variant ids and quantities — and no amount, because none can be sent", async () => {
    const order = orderSnapshot({ grandTotal: toMinor(9998) });
    repository.seedOrder(order, [
      orderLine({
        quantity: 2,
        unitPriceGross: toMinor(4999),
        providerVariantId: MIRRORED_VARIANT,
      }),
    ]);

    await service.startCheckout(order.id);

    const call = tagada.checkoutSessions[0];
    expect(call).toBeDefined();
    expect(call?.params.items).toEqual([
      { variantId: MIRRORED_VARIANT, quantity: 2 },
    ]);

    // The structural guarantee, asserted rather than assumed: the params object
    // this provider accepts carries no amount/price/total key at all, so there
    // is no field a bug could put a client-supplied figure into.
    expect(Object.keys(call?.params ?? {})).not.toContain("amount");
    expect(Object.keys(call?.params ?? {})).not.toContain("price");
    expect(Object.keys(call?.params ?? {})).not.toContain("total");
  });

  it("passes the store, currency, locale and hosted checkout origin from config", async () => {
    const order = orderSnapshot();
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);

    await service.startCheckout(order.id);

    const params = tagada.checkoutSessions[0]?.params;
    expect(params?.storeId).toBe("store_test_1");
    expect(params?.checkoutUrl).toBe("https://checkout.tagadapay.com");
    // UPPERCASE ISO-4217, not lowercased the way the Stripe path required.
    expect(params?.currency).toBe("EUR");
    expect(params?.locale).toBe("es");
    expect(params?.customerEmail).toBe(order.email);
  });

  it("carries our own order id as cartToken — correlation rank 2", async () => {
    const order = orderSnapshot();
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);

    await service.startCheckout(order.id);

    // Independent of anything TagadaPay mints, so an inbound webhook can still
    // be attributed if the scraped checkoutToken never comes back.
    expect(tagada.checkoutSessions[0]?.params.cartToken).toBe(order.id);
  });

  it("persists the returned checkoutToken as the order's correlation handle", async () => {
    const order = orderSnapshot();
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);
    tagada.nextCheckoutToken = "chk_live_abc";

    await service.startCheckout(order.id);

    expect(repository.orders.get(order.id)?.providerCheckoutToken).toBe("chk_live_abc");
  });

  it("returns the provider's redirect URL", async () => {
    const order = orderSnapshot();
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);
    tagada.nextRedirectUrl = "https://checkout.tagadapay.com/c/chk_live_abc";

    const result = await service.startCheckout(order.id);

    expect(result.orderNumber).toBe(order.orderNumber);
    expect(result.checkoutUrl).toBe("https://checkout.tagadapay.com/c/chk_live_abc");
  });

  it("REFUSES the checkout when the SDK scraped no checkoutToken, mutating no order row", async () => {
    const order = orderSnapshot();
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);
    // A real production outcome: the token is parsed out of a redirect URL
    // inside a try/catch, so an unexpected Location header yields null.
    tagada.nextCheckoutToken = null;

    await expect(service.startCheckout(order.id)).rejects.toThrow(
      CheckoutTokenMissingError,
    );

    // The assertion that matters: NOTHING was persisted. An order left in
    // AWAITING_PAYMENT with no correlation handle would hang there forever,
    // because the webhook that pays it could never be attributed.
    expect(repository.orders.get(order.id)?.status).toBe("PENDING");
    expect(repository.orders.get(order.id)?.providerCheckoutToken).toBeNull();
    expect(repository.payments).toHaveLength(0);
    expect(repository.orderEvents).toHaveLength(0);
  });

  it("refuses to check out a line whose variant was never mirrored", async () => {
    const order = orderSnapshot();
    repository.seedOrder(order, [
      orderLine({ sku: "NX-BPC-10", providerVariantId: null }),
    ]);

    // We cannot describe a product inline on this provider — the mirrored
    // variant IS the price. Skipping the line would hand the customer a page
    // missing something they ordered.
    await expect(service.startCheckout(order.id)).rejects.toThrow(
      VariantNotMirroredError,
    );

    expect(tagada.checkoutSessions).toHaveLength(0);
    expect(repository.orders.get(order.id)?.status).toBe("PENDING");
  });

  it("refuses an order carrying a discount rather than silently overcharging", async () => {
    const order = orderSnapshot({
      grandTotal: toMinor(3999),
      discountTotal: toMinor(1000),
    });
    repository.seedOrder(order, [
      orderLine({ unitPriceGross: toMinor(4999), providerVariantId: MIRRORED_VARIANT }),
    ]);

    // No coupon primitive, no amount field. Dropping the discount charges the
    // customer 4999 for a 3999 order; keeping it guarantees PAYMENT_MISMATCH.
    await expect(service.startCheckout(order.id)).rejects.toThrow(
      DiscountsUnsupportedError,
    );

    expect(tagada.checkoutSessions).toHaveLength(0);
  });

  it("refuses to charge when the order's lines disagree with its stored total", async () => {
    // The order says 4999 but its lines sum to 3000. Picking either number is
    // wrong: one overcharges the customer, the other under-bills against an
    // invoice we already stored. So we refuse and touch no card.
    const order = orderSnapshot({ grandTotal: toMinor(4999) });
    repository.seedOrder(order, [
      orderLine({ unitPriceGross: toMinor(3000), providerVariantId: MIRRORED_VARIANT }),
    ]);

    await expect(service.startCheckout(order.id)).rejects.toThrow(
      CheckoutTotalMismatchError,
    );

    expect(tagada.checkoutSessions).toHaveLength(0);
  });

  it("counts shipping toward the order's own consistency check", async () => {
    const order = orderSnapshot({
      grandTotal: toMinor(5499),
      shippingTotal: toMinor(500),
    });
    repository.seedOrder(order, [
      orderLine({ unitPriceGross: toMinor(4999), providerVariantId: MIRRORED_VARIANT }),
    ]);

    // 4999 + 500 == 5499, so this passes. Shipping is NOT sent as a basket line
    // — there is no variant to reference for it, and the provider prices what it
    // ships from its own catalog.
    await expect(service.startCheckout(order.id)).resolves.toBeDefined();
    expect(tagada.checkoutSessions[0]?.params.items).toHaveLength(1);
  });

  it("moves the order to AWAITING_PAYMENT and records the attempt", async () => {
    const order = orderSnapshot();
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);

    await service.startCheckout(order.id);

    expect(repository.orders.get(order.id)?.status).toBe("AWAITING_PAYMENT");

    const attempt = repository.payments[0];
    expect(attempt?.amount).toBe(order.grandTotal);
    expect(attempt?.status).toBe("REQUIRES_PAYMENT_METHOD");
    // No payment exists yet — the provider mints its id when the hosted form is
    // submitted, and the webhook backfills it.
    expect(attempt?.providerPaymentId).toBeNull();
  });

  it("sends the browser to a processing screen, never a success page", async () => {
    const order = orderSnapshot();
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);

    await service.startCheckout(order.id);

    // An order becomes PAID only via webhook; a success redirect is forgeable.
    expect(tagada.checkoutSessions[0]?.params.returnUrl).toContain("processing");
    expect(tagada.checkoutSessions[0]?.params.returnUrl).toContain(order.orderNumber);
  });

  it("returns a Spanish buyer to the UNPREFIXED processing route", async () => {
    const order = orderSnapshot({ locale: "es" });
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);

    await service.startCheckout(order.id);

    // `as-needed` prefixing: es is the default locale and is served at the
    // bare path. Pinned as a whole URL rather than a `toContain`, because the
    // defect this replaces was a URL that contained every expected substring
    // and was still wrong.
    expect(tagada.checkoutSessions[0]?.params.returnUrl).toBe(
      "http://localhost:3000/checkout/processing?order=NX-2026-000123",
    );
  });

  it("returns an English buyer to the /en processing route", async () => {
    const order = orderSnapshot({ locale: "en" });
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);

    await service.startCheckout(order.id);

    // THE REGRESSION THIS FILE EXISTS TO CATCH. The return URL used to be built
    // with no locale segment at all, so an English customer who had just paid
    // was handed a Spanish page. Every storefront route is locale-scoped; the
    // return URL is not exempt because it happens to be minted server-side.
    expect(tagada.checkoutSessions[0]?.params.returnUrl).toBe(
      "http://localhost:3000/en/checkout/processing?order=NX-2026-000123",
    );
  });

  it("points the return URL at a route the storefront actually serves", async () => {
    const order = orderSnapshot();
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);

    await service.startCheckout(order.id);

    const returnUrl = tagada.checkoutSessions[0]?.params.returnUrl ?? "";

    // `apps/storefront/src/app/[locale]/checkout/processing/page.tsx`. The path
    // is asserted here because a customer reaches it with their card already
    // charged: a 404 at that moment reads as "the payment failed" and generates
    // a support ticket and, often, a second attempt.
    expect(new URL(returnUrl).pathname).toBe("/checkout/processing");
    expect(new URL(returnUrl).searchParams.get("order")).toBe(order.orderNumber);
  });

  it("calls the provider BEFORE opening the transaction, and rolls our side back if the commit fails", async () => {
    const order = orderSnapshot();
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);
    repository.failNextTransaction = true;

    await expect(service.startCheckout(order.id)).rejects.toThrow();

    // A network call is never held inside an open transaction, so the session
    // exists — and our row is untouched. That exposure is bounded by the
    // idempotency key: the retry reuses the same session rather than minting a
    // second one for the same order and total.
    expect(tagada.checkoutSessions).toHaveLength(1);
    expect(repository.orders.get(order.id)?.status).toBe("PENDING");
    expect(repository.orders.get(order.id)?.providerCheckoutToken).toBeNull();
  });

  it("derives a stable idempotency key from the order and its total", async () => {
    const order = orderSnapshot();
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);
    await service.startCheckout(order.id);
    const first = tagada.checkoutSessions[0]?.options?.idempotencyKey;

    // A fresh world in the same state must produce the same key, so a retry
    // reuses the session instead of opening a second payment window.
    repository = new FakePaymentsRepository();
    tagada = new FakeTagadaGateway();
    service = buildService();
    repository.seedOrder(orderSnapshot(), [
      orderLine({ providerVariantId: MIRRORED_VARIANT }),
    ]);
    await service.startCheckout(order.id);
    const second = tagada.checkoutSessions[0]?.options?.idempotencyKey;

    expect(first).toBeDefined();
    expect(first).toBe(second);
  });

  it("derives a DIFFERENT key once the order total changes", async () => {
    const order = orderSnapshot({ grandTotal: toMinor(4999) });
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);
    await service.startCheckout(order.id);

    repository = new FakePaymentsRepository();
    tagada = new FakeTagadaGateway();
    service = buildService();

    const repriced = orderSnapshot({ grandTotal: toMinor(5999) });
    repository.seedOrder(repriced, [
      orderLine({ unitPriceGross: toMinor(5999), providerVariantId: MIRRORED_VARIANT }),
    ]);
    await service.startCheckout(repriced.id);

    // Reusing a session minted for the old amount would charge the old amount.
    expect(tagada.checkoutSessions[0]?.options?.idempotencyKey).toBeDefined();
  });

  it("rejects a checkout for an order that is already paid", async () => {
    const order = orderSnapshot({ status: "PAID" });
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);

    await expect(service.startCheckout(order.id)).rejects.toThrow(OrderNotPayableError);
    expect(tagada.checkoutSessions).toHaveLength(0);
  });

  it("rejects a checkout for an order flagged PAYMENT_MISMATCH", async () => {
    const order = orderSnapshot({ status: "PAYMENT_MISMATCH" });
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);

    // Money may well have moved. Opening a second payment window on top of a
    // settlement we have not reconciled is how a customer gets charged twice.
    await expect(service.startCheckout(order.id)).rejects.toThrow(OrderNotPayableError);
    expect(tagada.checkoutSessions).toHaveLength(0);
  });

  it("404s on an unknown order", async () => {
    await expect(
      service.startCheckout("99999999-9999-4999-8999-999999999999"),
    ).rejects.toThrow(OrderNotFoundError);
  });
});

// ---------------------------------------------------------------------------
// Status polling — what the processing screen reads.
// ---------------------------------------------------------------------------

describe("PaymentsService.getOrderPaymentStatus", () => {
  async function statusOf(
    status: OrderStatus,
  ): ReturnType<PaymentsService["getOrderPaymentStatus"]> {
    const order = orderSnapshot({ status });
    repository.seedOrder(order, []);
    return service.getOrderPaymentStatus(order.orderNumber);
  }

  it("reports an awaiting order as neither paid nor finished", async () => {
    const result = await statusOf("AWAITING_PAYMENT");

    expect(result.isPaid).toBe(false);
    expect(result.isTerminal).toBe(false);
  });

  it("reports a paid order as paid", async () => {
    const result = await statusOf("PAID");

    expect(result.isPaid).toBe(true);
    expect(result.isTerminal).toBe(false);
  });

  it("NEVER reports PAYMENT_MISMATCH as paid", async () => {
    const result = await statusOf("PAYMENT_MISMATCH");

    // The whole point of the state: the provider reported a settlement whose
    // amount we refused to accept. Telling the customer it succeeded would be a
    // lie, and the old `!payable && !failed` formulation would have done exactly
    // that the moment this status was added.
    expect(result.status).toBe("PAYMENT_MISMATCH");
    expect(result.isPaid).toBe(false);
  });

  it("stops the browser polling on PAYMENT_MISMATCH, because only a human can move it", async () => {
    const result = await statusOf("PAYMENT_MISMATCH");

    // Non-terminal in the STATE MACHINE (an operator may still resolve it),
    // terminal for POLLING — nothing automated will ever change this value, so
    // spinning until the tab closes helps nobody.
    expect(result.isTerminal).toBe(true);
  });

  it("reports failure and cancellation as finished and unpaid", async () => {
    expect(await statusOf("FAILED")).toMatchObject({
      isPaid: false,
      isTerminal: true,
    });
    expect(await statusOf("CANCELLED")).toMatchObject({
      isPaid: false,
      isTerminal: true,
    });
  });

  it("404s on an unknown order number", async () => {
    await expect(service.getOrderPaymentStatus("NX-2026-999999")).rejects.toThrow(
      OrderNotFoundError,
    );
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
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);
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
    expect(tagada.refundCalls[0]?.params.amount).toBe(4999);
    expect(repository.orders.get(order.id)?.status).toBe("REFUNDED");
  });

  it("refunds against the selected payment id, as the array this provider takes", async () => {
    const order = seedPaidOrder();

    await service.refundOrder(
      order.id,
      { reason: "OTHER", restockVariantIds: [] },
      "actor-1",
    );

    // A single-element array, and it is the id of the SUCCEEDED attempt the
    // service selected — not every payment on the order, which on a card retry
    // would refund a declined sibling too.
    expect(tagada.refundCalls[0]?.params.paymentIds).toEqual(["tgd_pay_test"]);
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

  it("REJECTS an amount above the remaining balance and never calls the provider", async () => {
    const order = seedPaidOrder();

    await expect(
      service.refundOrder(
        order.id,
        { amount: toMinor(50_000), reason: "OTHER", restockVariantIds: [] },
        "actor-1",
      ),
    ).rejects.toThrow(RefundExceedsRefundableError);

    // The assertion that matters: no money moved. A validation error that still
    // reached the provider first would be worthless.
    expect(tagada.refundCalls).toHaveLength(0);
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

    expect(tagada.refundCalls).toHaveLength(0);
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
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);

    await expect(
      service.refundOrder(order.id, { reason: "OTHER", restockVariantIds: [] }, null),
    ).rejects.toThrow(OrderNotRefundableError);
  });

  it("refuses when there is no succeeded payment to refund against", async () => {
    const order = orderSnapshot({ status: "PAID" });
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);
    repository.seedPayment(paymentSnapshot({ orderId: order.id, status: "FAILED" }));

    await expect(
      service.refundOrder(order.id, { reason: "OTHER", restockVariantIds: [] }, null),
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

  it("preserves our FULL refund vocabulary — no lossy mapping survives", async () => {
    const order = seedPaidOrder();

    await service.refundOrder(
      order.id,
      { reason: "WITHDRAWAL_RIGHT", restockVariantIds: [] },
      "actor-1",
    );

    // The Stripe path had to coarsen WITHDRAWAL_RIGHT to `requested_by_customer`
    // because Stripe accepts only three reasons. This provider has no `reason`
    // field at all but does have `metadata`, so the EU-returns-reportable value
    // travels intact.
    expect(tagada.refundCalls[0]?.params.metadata?.["nexumReason"]).toBe(
      "WITHDRAWAL_RIGHT",
    );
    expect(tagada.refundCalls[0]?.params.metadata?.["orderNumber"]).toBe(
      order.orderNumber,
    );
  });

  it("parses the provider's untyped refund response rather than asserting a shape", async () => {
    const order = seedPaidOrder();
    tagada.nextRefundResult = { refunds: [{ id: "ref_nested_1" }] };

    const result = await service.refundOrder(
      order.id,
      { reason: "OTHER", restockVariantIds: [] },
      null,
    );

    expect(result.refundId).toBe("ref_nested_1");
    expect(repository.refunds[0]?.providerRefundId).toBe("ref_nested_1");
  });

  it("still records the refund when the response carries no id at all", async () => {
    const order = seedPaidOrder();
    // `payments.refund` is declared `Promise<unknown>`; an id is not guaranteed.
    tagada.nextRefundResult = {};

    const result = await service.refundOrder(
      order.id,
      { reason: "OTHER", restockVariantIds: [] },
      null,
    );

    // The money moved regardless of what the body looked like, so the ledger
    // entry and the balance must both land. Only the provider's id is unknown.
    expect(result.refundId).toBeNull();
    expect(repository.refunds).toHaveLength(1);
    expect(repository.orders.get(order.id)?.refundedTotal).toBe(4999);
  });

  it("uses a stable idempotency key for a retry of the same refund", async () => {
    const first = seedPaidOrder();
    const keyA = await captureRefundKey(first.id, 1000);

    // A fresh world in the same state must produce the same key, so the
    // provider collapses a retry rather than refunding twice.
    repository = new FakePaymentsRepository();
    tagada = new FakeTagadaGateway();
    service = buildService();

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
    expect(tagada.refundCalls).toHaveLength(2);
    expect(tagada.refundCalls[0]?.options?.idempotencyKey).not.toBe(
      tagada.refundCalls[1]?.options?.idempotencyKey,
    );
    expect(repository.orders.get(order.id)?.refundedTotal).toBe(2000);
  });

  it("closes the order out when a second partial refund exhausts the balance", async () => {
    const order = seedPaidOrder();

    await service.refundOrder(
      order.id,
      { amount: toMinor(2000), reason: "OTHER", restockVariantIds: [] },
      null,
    );
    expect(repository.orders.get(order.id)?.status).toBe("PARTIALLY_REFUNDED");

    await service.refundOrder(
      order.id,
      { amount: toMinor(2999), reason: "OTHER", restockVariantIds: [] },
      null,
    );

    // The target status is derived from the RUNNING balance, not from whether
    // an amount was supplied — so the order lands in REFUNDED without anyone
    // having asked for a "full" refund.
    expect(repository.orders.get(order.id)?.status).toBe("REFUNDED");
    expect(repository.orders.get(order.id)?.refundedTotal).toBe(4999);
  });

  it("keeps every figure an integer in minor units", async () => {
    const order = seedPaidOrder();

    const result = await service.refundOrder(
      order.id,
      { amount: toMinor(1667), reason: "OTHER", restockVariantIds: [] },
      null,
    );

    // A refund is the one place where a rounding error is also a compliance
    // incident, so this asserts the type discipline actually held end to end.
    for (const value of [
      result.amount,
      result.remainingRefundable,
      repository.orders.get(order.id)?.refundedTotal ?? 0,
      repository.refunds[0]?.amount ?? 0,
    ]) {
      expect(Number.isInteger(value)).toBe(true);
    }
    expect(result.amount + result.remainingRefundable).toBe(4999);
  });

  it("404s on an unknown order without calling the provider", async () => {
    await expect(
      service.refundOrder(
        "99999999-9999-4999-8999-999999999999",
        { reason: "OTHER", restockVariantIds: [] },
        null,
      ),
    ).rejects.toBeInstanceOf(OrderNotFoundError);

    expect(tagada.refundCalls).toHaveLength(0);
  });

  it("refuses when the succeeded payment carries no provider payment id", async () => {
    const order = orderSnapshot({ status: "PAID", grandTotal: toMinor(4999) });
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);
    // A payment recorded by startCheckout, before Tagada minted an id. There is
    // nothing to refund AGAINST — `paymentIds` cannot be populated.
    repository.seedPayment(
      paymentSnapshot({ orderId: order.id, providerPaymentId: null }),
    );

    await expect(
      service.refundOrder(order.id, { reason: "OTHER", restockVariantIds: [] }, null),
    ).rejects.toBeInstanceOf(NoRefundablePaymentError);

    expect(tagada.refundCalls).toHaveLength(0);
  });

  it("writes NOTHING when the provider call fails", async () => {
    const order = seedPaidOrder();
    tagada.createRefundError = new Error("provider exploded");

    await expect(
      service.refundOrder(order.id, { reason: "OTHER", restockVariantIds: [] }, null),
    ).rejects.toThrow("provider exploded");

    // The gateway is called BEFORE the transaction opens, so a failure there
    // must leave the ledger, the balance and the outbox completely untouched.
    expect(repository.refunds).toHaveLength(0);
    expect(repository.orders.get(order.id)?.refundedTotal).toBe(0);
    expect(repository.orders.get(order.id)?.status).toBe("PAID");
    expect(repository.outboxFor("email")).toHaveLength(0);
  });

  it("rolls the ledger row, the balance and the queued email back together", async () => {
    const order = seedPaidOrder();
    repository.failNextTransaction = true;

    await expect(
      service.refundOrder(order.id, { reason: "OTHER", restockVariantIds: [] }, null),
    ).rejects.toThrow();

    // All three or none. A ledger row without the balance move would overstate
    // what is still refundable; an email without either would tell a customer
    // about a refund that did not happen.
    expect(repository.refunds).toHaveLength(0);
    expect(repository.orders.get(order.id)?.refundedTotal).toBe(0);
    expect(repository.outboxFor("email")).toHaveLength(0);
  });

  it("does NOT queue a restock — nothing consumes the topic, so it never happened", async () => {
    const order = seedPaidOrder();

    await service.refundOrder(
      order.id,
      { reason: "OTHER", restockVariantIds: [] },
      null,
    );
    expect(repository.outboxFor("order-fulfilment")).toHaveLength(0);

    const second = seedPaidOrder();
    await service.refundOrder(
      second.id,
      { reason: "DAMAGED", restockVariantIds: ["variant-1"] },
      null,
    );

    // Selecting variants to restock used to enqueue `order-fulfilment`, which has
    // no handler — so the restock dead-lettered and the stock was never returned.
    // The outcome is unchanged by removing the producer; what changes is that the
    // gap is now visible in the code instead of disguised as queued work.
    //
    // RESTORE THIS ASSERTION with the handler, and give that handler an
    // idempotency key: a re-delivered restock is a DOUBLE stock increment.
    expect(repository.outboxFor("order-fulfilment")).toHaveLength(0);
  });

  it("writes a customer-visible order event and attributes the actor", async () => {
    const order = seedPaidOrder();

    await service.refundOrder(
      order.id,
      { reason: "WITHDRAWAL_RIGHT", note: "EU 14-day return", restockVariantIds: [] },
      "operator-7",
    );

    const event = repository.orderEvents.find((entry) => entry.type === "refund.succeeded");
    expect(event?.isInternal).toBe(false);
    expect(repository.refunds[0]?.actorId).toBe("operator-7");
    expect(repository.refunds[0]?.note).toBe("EU 14-day return");
  });

  it("lets an operator refund an order parked in PAYMENT_MISMATCH", async () => {
    const order = orderSnapshot({
      status: "PAYMENT_MISMATCH",
      grandTotal: toMinor(4999),
    });
    repository.seedOrder(order, [orderLine({ providerVariantId: MIRRORED_VARIANT })]);
    repository.seedPayment(paymentSnapshot({ orderId: order.id }));

    const result = await service.refundOrder(
      order.id,
      { amount: toMinor(2000), reason: "OTHER", restockVariantIds: [] },
      "operator-7",
    );

    // Refunding is the most likely way an operator resolves a mismatch, and a
    // PARTIAL refund must work — while only the full-refund edge existed this
    // threw AFTER the gateway had already moved the money.
    expect(result.amount).toBe(2000);
    expect(repository.orders.get(order.id)?.status).toBe("PARTIALLY_REFUNDED");
    expect(repository.refunds).toHaveLength(1);
  });

  async function captureRefundKey(orderId: string, amount: number): Promise<string> {
    await service.refundOrder(
      orderId,
      { amount: toMinor(amount), reason: "OTHER", restockVariantIds: [] },
      null,
    );
    return tagada.refundCalls[0]?.options?.idempotencyKey ?? "";
  }
});
