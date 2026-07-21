import { parseServerEnv, type ServerEnv } from "@nexum/config";
import { createLogger, type Logger } from "@nexum/observability";
import {
  TagadaAPIError,
  TagadaAuthenticationError,
  TagadaConnectionError,
  TagadaError,
  TagadaRateLimitError,
  TagadaTimeoutError,
  TagadaValidationError,
  type CheckoutInitParams,
  type Payment,
  type PaymentRefundParams,
  type Product,
  type ProductCreateParams,
  type ProductListParams,
  type RequestOptions,
  type TagadaList,
  type Webhook,
  type WebhookCreateParams,
} from "@tagadapay/node-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  PaymentProviderRequestError,
  PaymentProviderUnavailableError,
  TagadaBootCheckFailedError,
} from "../payments.errors";
import { tagadaPayment, tagadaProduct, tagadaWebhook } from "../testing/tagada-objects";
import {
  describeTagadaError,
  LiveTagadaGateway,
  toPaymentProviderError,
  type TagadaSdkSurface,
} from "./live-tagada.gateway";

/**
 * These tests exercise the ADAPTER, not the SDK: the widening of our narrow
 * checkout params back onto `CheckoutInitParams`, the translation of the SDK's
 * error taxonomy into this codebase's named errors, and the guarantee that
 * `TagadaAPIError.raw` never reaches a log line.
 *
 * No network is involved and no cast is used. `LiveTagadaGateway.createClient`
 * is a protected seam; the stub below implements `TagadaSdkSurface`, which the
 * real `Tagada` class is proven assignable to in the adapter itself.
 */

const TEST_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://nexum:nexum@localhost:5432/nexum",
  DIRECT_DATABASE_URL: "postgresql://nexum:nexum@localhost:5432/nexum",
  JWT_ACCESS_SECRET: "a".repeat(32),
  TAGADA_API_KEY: "sk_crm_test_abc123def456ghi789",
  TAGADA_STORE_ID: "store_test_1",
  TAGADA_WEBHOOK_SECRET: "c".repeat(32),
  TAGADA_CHECKOUT_URL: "https://checkout.tagadapay.test",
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

interface SdkCall<TParams> {
  readonly params: TParams;
  readonly opts: RequestOptions | undefined;
}

/**
 * A hand-written `TagadaSdkSurface`. Implementing the interface rather than
 * mocking the class is what keeps this file cast-free: if the SDK changes a
 * signature, this stub stops compiling.
 */
class StubTagadaSdk implements TagadaSdkSurface {
  readonly sessionCalls: SdkCall<CheckoutInitParams>[] = [];
  readonly refundCalls: SdkCall<PaymentRefundParams>[] = [];
  readonly productCreateCalls: SdkCall<ProductCreateParams>[] = [];
  readonly productListCalls: SdkCall<ProductListParams>[] = [];
  readonly retrievedPaymentIds: string[] = [];
  readonly deletedWebhookIds: string[] = [];

  /** Thrown by whichever method is named, so one stub covers every path. */
  failures = new Map<string, unknown>();

  nextCheckoutToken: string | null = "chk_tok_1";

  private raise(method: string): void {
    if (this.failures.has(method)) {
      throw this.failures.get(method);
    }
  }

  readonly checkout = {
    createSession: async (
      params: CheckoutInitParams,
      opts?: RequestOptions,
    ): Promise<{ redirectUrl: string; checkoutToken: string | null }> => {
      this.raise("checkout.createSession");
      this.sessionCalls.push({ params, opts });

      return {
        redirectUrl: "https://checkout.tagadapay.test/c/chk_tok_1",
        checkoutToken: this.nextCheckoutToken,
      };
    },
  };

  readonly payments = {
    // Unused trailing parameters are OMITTED rather than underscore-prefixed:
    // a shorter function is assignable to a longer signature, and the repo's
    // no-unused-vars rule has no ignore pattern.
    retrieve: async (paymentId: string): Promise<Payment> => {
      this.raise("payments.retrieve");
      this.retrievedPaymentIds.push(paymentId);

      return tagadaPayment({ id: paymentId });
    },
    refund: async (
      params: PaymentRefundParams,
      opts?: RequestOptions,
    ): Promise<unknown> => {
      this.raise("payments.refund");
      this.refundCalls.push({ params, opts });

      return { id: "ref_1" };
    },
  };

  readonly products = {
    list: async (
      params: ProductListParams,
      opts?: RequestOptions,
    ): Promise<TagadaList<Product>> => {
      this.raise("products.list");
      this.productListCalls.push({ params, opts });

      return { data: [], total: 0, page: 1, pageSize: 1, totalPages: 0, hasMore: false };
    },
    create: async (
      params: ProductCreateParams,
      opts?: RequestOptions,
    ): Promise<{
      id: string;
      variants: Array<{ id: string; name: string; prices: Array<{ id: string }> }>;
    }> => {
      this.raise("products.create");
      this.productCreateCalls.push({ params, opts });

      return { id: "prod_1", variants: [] };
    },
    update: async (productId: string): Promise<Product> => {
      this.raise("products.update");

      return tagadaProduct({ id: productId });
    },
    retrieve: async (productId: string): Promise<Product> => {
      this.raise("products.retrieve");

      return tagadaProduct({ id: productId });
    },
  };

  readonly webhooks = {
    list: async (): Promise<Webhook[]> => {
      this.raise("webhooks.list");

      return [tagadaWebhook()];
    },
    create: async (params: WebhookCreateParams): Promise<Webhook> => {
      this.raise("webhooks.create");

      return tagadaWebhook({ url: params.url });
    },
    del: async (id: string): Promise<{ success: boolean; id: string }> => {
      this.raise("webhooks.del");
      this.deletedWebhookIds.push(id);

      return { success: true, id };
    },
  };
}

class TestableTagadaGateway extends LiveTagadaGateway {
  clientBuilds = 0;

  constructor(
    config: ServerEnv,
    logger: Logger,
    private readonly stub: TagadaSdkSurface,
  ) {
    super(config, logger);
  }

  protected override createClient(): TagadaSdkSurface {
    this.clientBuilds += 1;

    return this.stub;
  }
}

let config: ServerEnv;
let logger: Logger;
let sdk: StubTagadaSdk;
let gateway: TestableTagadaGateway;

const OPTIONS: RequestOptions = { idempotencyKey: "checkout:order-1:4999" };

beforeEach(() => {
  config = parseServerEnv(TEST_ENV);
  logger = createLogger({ level: "silent", nodeEnv: "test", serviceName: "api" });
  sdk = new StubTagadaSdk();
  gateway = new TestableTagadaGateway(config, logger, sdk);
});

describe("describeTagadaError", () => {
  it("classifies a rate limit as retryable even though it extends TagadaAPIError", () => {
    // The narrowing-order regression: an `instanceof TagadaAPIError` arm placed
    // first would classify a 429 as a permanent rejection.
    const described = describeTagadaError(
      new TagadaRateLimitError({ requestId: "req_1", retryAfter: 30 }),
    );

    expect(described.kind).toBe("TagadaRateLimitError");
    expect(described.retryable).toBe(true);
    expect(described.providerStatusCode).toBe(429);
    expect(described.requestId).toBe("req_1");
  });

  it("classifies an API rejection as NOT retryable and keeps the request id", () => {
    const described = describeTagadaError(
      new TagadaAuthenticationError({ requestId: "req_2" }),
    );

    expect(described.kind).toBe("TagadaAuthenticationError");
    expect(described.retryable).toBe(false);
    expect(described.providerStatusCode).toBe(401);
    expect(described.providerCode).toBe("authentication_error");
    expect(described.requestId).toBe("req_2");
  });

  it("classifies a validation failure as NOT retryable", () => {
    const described = describeTagadaError(
      new TagadaValidationError({ errors: [{ field: "storeId", message: "required" }] }),
    );

    expect(described.retryable).toBe(false);
    expect(described.providerStatusCode).toBe(400);
  });

  it("classifies transport failures as retryable", () => {
    expect(describeTagadaError(new TagadaConnectionError()).retryable).toBe(true);
    expect(describeTagadaError(new TagadaTimeoutError()).retryable).toBe(true);
  });

  it("classifies an unrecognised SDK error as retryable", () => {
    // Safe direction: the gateway has written nothing of ours, and every
    // mutating call carries an idempotency key.
    expect(describeTagadaError(new TagadaError("something new")).retryable).toBe(true);
  });

  it("marks a non-SDK throw as unknown and NOT retryable", () => {
    const described = describeTagadaError(new TypeError("cannot read x of undefined"));

    expect(described.kind).toBe("unknown");
    expect(described.retryable).toBe(false);
  });

  it("survives a thrown non-Error value", () => {
    const described = describeTagadaError("just a string");

    expect(described.kind).toBe("unknown");
    expect(described.message).toBe("a non-Error value was thrown");
  });

  it("NEVER exposes TagadaAPIError.raw", () => {
    // `raw` is the decoded response body: customer identifiers, and on some
    // endpoints card metadata. It must not reach a log aggregator.
    const error = new TagadaAPIError({
      message: "Bad request",
      statusCode: 400,
      requestId: "req_3",
      raw: { customerEmail: "leak@example.com", pan: "4242424242424242" },
    });

    const described = describeTagadaError(error);

    expect(Object.keys(described)).not.toContain("raw");
    expect(JSON.stringify(described)).not.toContain("leak@example.com");
    expect(JSON.stringify(described)).not.toContain("4242424242424242");
  });
});

describe("toPaymentProviderError", () => {
  it("maps a retryable failure to PaymentProviderUnavailableError", () => {
    const mapped = toPaymentProviderError("createRefund", new TagadaTimeoutError());

    expect(mapped).toBeInstanceOf(PaymentProviderUnavailableError);
    expect(mapped).toBeInstanceOf(Error);
  });

  it("maps a rejection to PaymentProviderRequestError carrying the provider detail", () => {
    const mapped = toPaymentProviderError(
      "createCheckoutSession",
      new TagadaAuthenticationError({ requestId: "req_4" }),
    );

    expect(mapped).toBeInstanceOf(PaymentProviderRequestError);

    if (!(mapped instanceof PaymentProviderRequestError)) {
      throw new Error("expected a PaymentProviderRequestError");
    }

    expect(mapped.operation).toBe("createCheckoutSession");
    expect(mapped.providerStatusCode).toBe(401);
    expect(mapped.providerCode).toBe("authentication_error");
  });

  it("returns a non-SDK error UNCHANGED", () => {
    // A TypeError out of the adapter is our defect, not a provider condition.
    // Dressing it up as a provider error would hand it to a retry queue that
    // would replay the same bug forever.
    const bug = new TypeError("boom");

    expect(toPaymentProviderError("listProducts", bug)).toBe(bug);
  });
});

describe("LiveTagadaGateway.createCheckoutSession", () => {
  const params = {
    storeId: "store_test_1",
    items: [{ variantId: "var_1", quantity: 2 }],
    currency: "EUR",
    locale: "es",
    checkoutUrl: "https://checkout.tagadapay.test",
    returnUrl: "https://shop.test/checkout/processing",
    cartToken: "order-uuid-1",
    customerEmail: "buyer@example.com",
  };

  it("widens our narrow params onto CheckoutInitParams field for field", async () => {
    await gateway.createCheckoutSession(params, OPTIONS);

    const [call] = sdk.sessionCalls;

    expect(call).toBeDefined();
    expect(call?.params).toEqual({
      storeId: "store_test_1",
      items: [{ variantId: "var_1", quantity: 2 }],
      currency: "EUR",
      locale: "es",
      checkoutUrl: "https://checkout.tagadapay.test",
      returnUrl: "https://shop.test/checkout/processing",
      cartToken: "order-uuid-1",
      customerEmail: "buyer@example.com",
    });
  });

  it("NEVER sends includeCheckoutToken", async () => {
    // `Checkout.js` sets this field itself when ours is falsy. Passing `true`
    // is truthy, short-circuits that branch, sends the literal `true` and
    // suppresses the very token we depend on for correlation.
    await gateway.createCheckoutSession(params, OPTIONS);

    const call = sdk.sessionCalls[0];

    if (call === undefined) {
      throw new Error("no session call was recorded");
    }

    expect("includeCheckoutToken" in call.params).toBe(false);
  });

  it("forwards the idempotency key verbatim", async () => {
    await gateway.createCheckoutSession(params, OPTIONS);

    expect(sdk.sessionCalls[0]?.opts).toEqual(OPTIONS);
  });

  it("passes a null checkoutToken through rather than inventing one", async () => {
    // The SDK scrapes this out of a redirect URL inside a try/catch, so null is
    // a real outcome. The gateway must report it, not paper over it — refusing
    // the checkout is PaymentsService's decision to make.
    sdk.nextCheckoutToken = null;

    const result = await gateway.createCheckoutSession(params, OPTIONS);

    expect(result.checkoutToken).toBeNull();
    expect(result.redirectUrl).toBe("https://checkout.tagadapay.test/c/chk_tok_1");
  });

  it("maps an SDK failure and logs the request id but not the raw body", async () => {
    const errorSpy = vi.spyOn(logger, "error");
    sdk.failures.set(
      "checkout.createSession",
      new TagadaAPIError({
        message: "Store not found",
        statusCode: 404,
        requestId: "req_5",
        raw: { customerEmail: "leak@example.com" },
      }),
    );

    await expect(gateway.createCheckoutSession(params, OPTIONS)).rejects.toBeInstanceOf(
      PaymentProviderRequestError,
    );

    expect(errorSpy).toHaveBeenCalledTimes(1);

    const logged = errorSpy.mock.calls[0]?.[0];

    expect(logged).toMatchObject({
      operation: "createCheckoutSession",
      kind: "TagadaAPIError",
      requestId: "req_5",
      retryable: false,
    });
    expect(JSON.stringify(logged)).not.toContain("leak@example.com");
  });
});

describe("LiveTagadaGateway outbound calls", () => {
  it("forwards refund params and options untouched", async () => {
    const refundParams: PaymentRefundParams = {
      paymentIds: ["pay_1"],
      amount: 1500,
      metadata: { orderId: "order-uuid-1", nexumReason: "CUSTOMER_REQUEST" },
    };
    const options: RequestOptions = { idempotencyKey: "refund:order-1:1500" };

    await gateway.createRefund(refundParams, options);

    expect(sdk.refundCalls).toEqual([{ params: refundParams, opts: options }]);
  });

  it("returns the refund response as unknown without interpreting it", async () => {
    const result = await gateway.createRefund({ paymentIds: ["pay_1"] }, OPTIONS);

    expect(result).toEqual({ id: "ref_1" });
  });

  it("passes reads straight through", async () => {
    await gateway.retrievePayment("pay_7");
    await gateway.listProducts({ storeId: "store_test_1", page: 1 });
    await gateway.deleteWebhookEndpoint("wh_1");

    expect(sdk.retrievedPaymentIds).toEqual(["pay_7"]);
    expect(sdk.productListCalls[0]?.params).toEqual({ storeId: "store_test_1", page: 1 });
    expect(sdk.deletedWebhookIds).toEqual(["wh_1"]);
  });

  it("maps a rate limit on a catalog write to PaymentProviderUnavailableError", async () => {
    sdk.failures.set("products.create", new TagadaRateLimitError({ retryAfter: 5 }));

    await expect(
      gateway.createProduct(
        { storeId: "store_test_1", name: "Test", variants: [] },
        OPTIONS,
      ),
    ).rejects.toBeInstanceOf(PaymentProviderUnavailableError);
  });

  it("builds the client once and reuses it", async () => {
    await gateway.retrievePayment("pay_1");
    await gateway.retrievePayment("pay_2");
    await gateway.listProducts({ storeId: "store_test_1", page: 1 });

    expect(gateway.clientBuilds).toBe(1);
  });
});

describe("LiveTagadaGateway.onModuleInit", () => {
  it("proves the store is reachable with the smallest possible read", async () => {
    await gateway.onModuleInit();

    expect(sdk.productListCalls[0]?.params).toEqual({
      storeId: "store_test_1",
      page: 1,
      per_page: 1,
    });
  });

  it("fails the boot with TagadaBootCheckFailedError naming the store", async () => {
    // A misconfigured key must kill the process, not the first customer's
    // checkout.
    sdk.failures.set("products.list", new TagadaAuthenticationError({}));

    await expect(gateway.onModuleInit()).rejects.toBeInstanceOf(
      TagadaBootCheckFailedError,
    );

    await expect(gateway.onModuleInit()).rejects.toThrow(/store_test_1/);
  });
});
