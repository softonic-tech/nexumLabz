import type { RequestOptions } from "@tagadapay/node-sdk";
import { beforeEach, describe, expect, it } from "vitest";

import type { TagadaGateway } from "../tagada/tagada.gateway";
import { FakeTagadaGateway } from "./fake-tagada.gateway";
import { tagadaPayment } from "./tagada-objects";

/**
 * The fake is test infrastructure, so it gets tested: a double that silently
 * stops recording, or that cannot produce the null-token outcome, turns every
 * suite that depends on it green for the wrong reason.
 */

const OPTIONS: RequestOptions = { idempotencyKey: "checkout:order-1:4999" };

const CHECKOUT_PARAMS = {
  storeId: "store_test_1",
  items: [{ variantId: "var_1", quantity: 3 }],
  currency: "EUR",
  locale: "en",
  checkoutUrl: "https://checkout.tagadapay.test",
  returnUrl: "https://shop.test/en/checkout/processing",
  cartToken: "order-uuid-1",
  customerEmail: "buyer@example.com",
};

let fake: FakeTagadaGateway;

beforeEach(() => {
  fake = new FakeTagadaGateway();
});

describe("FakeTagadaGateway", () => {
  it("is assignable to the port with no cast", () => {
    // The whole reason the port exists. If this line ever needs `as`, the fake
    // has drifted from the contract the live adapter honours.
    const gateway: TagadaGateway = fake;

    expect(gateway).toBe(fake);
  });

  it("records checkout sessions with their request options", async () => {
    const result = await fake.createCheckoutSession(CHECKOUT_PARAMS, OPTIONS);

    expect(fake.checkoutSessions).toEqual([
      { params: CHECKOUT_PARAMS, options: OPTIONS },
    ]);
    expect(result.checkoutToken).toBe("chk_test_tok_000000");
  });

  it("can produce a NULL checkout token", async () => {
    // The path that matters most: the SDK scrapes the token out of a redirect
    // URL inside a try/catch, so null is a real production outcome and the
    // "refuse to persist an uncorrelatable order" branch is only reachable in a
    // test if the fake can produce it.
    fake.nextCheckoutToken = null;

    const result = await fake.createCheckoutSession(CHECKOUT_PARAMS, OPTIONS);

    expect(result.checkoutToken).toBeNull();
  });

  it("can fail a checkout session", async () => {
    fake.createCheckoutSessionError = new Error("provider down");

    await expect(fake.createCheckoutSession(CHECKOUT_PARAMS, OPTIONS)).rejects.toThrow(
      "provider down",
    );
    expect(fake.checkoutSessions).toHaveLength(0);
  });

  it("records refunds and returns the configured unknown response", async () => {
    fake.nextRefundResult = { refund: { id: "ref_nested_1" } };

    const result = await fake.createRefund(
      { paymentIds: ["pay_1"], amount: 1500, metadata: { orderId: "o1" } },
      OPTIONS,
    );

    expect(result).toEqual({ refund: { id: "ref_nested_1" } });
    expect(fake.refundCalls[0]?.params.paymentIds).toEqual(["pay_1"]);
    expect(fake.refundCalls[0]?.options).toEqual(OPTIONS);
  });

  it("can fail a refund without recording it", async () => {
    fake.createRefundError = new Error("refund rejected");

    await expect(fake.createRefund({ paymentIds: ["pay_1"] }, OPTIONS)).rejects.toThrow(
      "refund rejected",
    );
    expect(fake.refundCalls).toHaveLength(0);
  });

  it("derives product ids from the request so mirroring can be asserted", async () => {
    const result = await fake.createProduct(
      {
        storeId: "store_test_1",
        name: "Creatine",
        variants: [
          {
            name: "300 g",
            sku: "CRE-300",
            grams: 300,
            active: true,
            default: true,
            price: 2999,
            compareAtPrice: null,
            prices: [
              {
                currencyOptions: { EUR: { amount: 2999 } },
                recurring: false,
                billingTiming: "immediate",
              },
            ],
          },
        ],
      },
      OPTIONS,
    );

    expect(result.id).toBe("prod_tagada_1");
    expect(result.variants).toEqual([
      { id: "var_tagada_1_0", name: "300 g", prices: [{ id: "price_tagada_1_0_0" }] },
    ]);
  });

  it("serves configured payments and falls back to a default", async () => {
    fake.paymentLookup.set("pay_known", tagadaPayment({ id: "pay_known", amount: 1234 }));

    expect((await fake.retrievePayment("pay_known")).amount).toBe(1234);
    expect((await fake.retrievePayment("pay_unknown")).id).toBe("pay_unknown");
    expect(fake.retrievedPaymentIds).toEqual(["pay_known", "pay_unknown"]);
  });

  it("records catalog and webhook administration calls", async () => {
    await fake.updateProduct("prod_1", { name: "Renamed" });
    await fake.listProducts({ storeId: "store_test_1", page: 1 });
    const webhook = await fake.createWebhookEndpoint({
      storeId: "store_test_1",
      url: "https://api.example.test/webhooks/tagada",
      eventTypes: ["payment/succeeded"],
    });
    await fake.listWebhookEndpoints("store_test_1");
    const deleted = await fake.deleteWebhookEndpoint("wh_1");

    expect(fake.productUpdates).toEqual([{ id: "prod_1", params: { name: "Renamed" } }]);
    expect(fake.productListCalls).toEqual([{ storeId: "store_test_1", page: 1 }]);
    expect(webhook.eventTypes).toEqual(["payment/succeeded"]);
    expect(fake.webhookListCalls).toEqual(["store_test_1"]);
    expect(deleted).toEqual({ success: true, id: "wh_1" });
    expect(fake.deletedWebhookIds).toEqual(["wh_1"]);
  });
});
