import type {
  Payment,
  PaymentRefundParams,
  Product,
  ProductCreateParams,
  ProductListParams,
  ProductUpdateParams,
  RequestOptions,
  TagadaList,
  Webhook,
  WebhookCreateParams,
} from "@tagadapay/node-sdk";

import type {
  TagadaCheckoutSessionParams,
  TagadaCheckoutSessionResult,
  TagadaGateway,
  TagadaProductCreateResult,
} from "../tagada/tagada.gateway";
import { tagadaPayment, tagadaProduct, tagadaWebhook } from "./tagada-objects";

/** One recorded outbound call: what we asked for, and how we asked for it. */
export interface RecordedGatewayCall<TParams> {
  readonly params: TParams;
  /**
   * `| undefined` because not every port method takes options. Where one does,
   * the `idempotencyKey` inside it is usually the thing under test.
   */
  readonly options: RequestOptions | undefined;
}

/** A recorded call that addresses an existing resource by id. */
export interface RecordedGatewayUpdate<TParams> {
  readonly id: string;
  readonly params: TParams;
}

/**
 * A TagadaPay double that records what it was asked to do.
 *
 * `implements TagadaGateway` with ZERO casts, which is the entire point of the
 * port: a drifting signature breaks this file at compile time instead of
 * letting a test pass against a contract the real adapter no longer honours.
 *
 * There is deliberately no `constructWebhookEvent` to stub here. Signature
 * verification is ours (`webhook/tagada-signature.ts`) and is exercised for
 * real in every webhook test — a webhook endpoint that skips verification lets
 * anyone on the internet mark orders paid, so it is the one part of the
 * integration that must never be faked.
 */
export class FakeTagadaGateway implements TagadaGateway {
  readonly checkoutSessions: RecordedGatewayCall<TagadaCheckoutSessionParams>[] = [];
  readonly refundCalls: RecordedGatewayCall<PaymentRefundParams>[] = [];
  readonly productCreates: RecordedGatewayCall<ProductCreateParams>[] = [];
  readonly productUpdates: RecordedGatewayUpdate<ProductUpdateParams>[] = [];
  readonly productListCalls: ProductListParams[] = [];
  readonly retrievedPaymentIds: string[] = [];
  readonly retrievedProductIds: string[] = [];
  readonly webhookCreates: WebhookCreateParams[] = [];
  readonly webhookListCalls: string[] = [];
  readonly deletedWebhookIds: string[] = [];

  /**
   * The token the next `createCheckoutSession` reports back.
   *
   * SETTABLE TO `null` ON PURPOSE. The SDK scrapes this value out of a redirect
   * URL inside a `try/catch`, so `null` is a real production outcome, and the
   * "refuse to persist an order with no correlation handle" path is only
   * testable if a fake can produce it.
   */
  nextCheckoutToken: string | null = "chk_test_tok_000000";
  nextRedirectUrl = "https://checkout.tagadapay.test/c/chk_test_tok_000000";

  /** Errors to raise instead of succeeding, for failure-path tests. */
  createCheckoutSessionError: Error | null = null;
  createRefundError: Error | null = null;

  /** What a refund call returns. `unknown` because the SDK declares it so. */
  nextRefundResult: unknown = { id: "ref_test_1" };

  /** Lookups for the read methods; unmatched ids fall back to a default object. */
  readonly paymentLookup = new Map<string, Payment>();
  readonly productLookup = new Map<string, Product>();
  readonly webhookLookup = new Map<string, Webhook[]>();

  /** What `listProducts` returns. Empty by default. */
  productListResult: TagadaList<Product> = {
    data: [],
    total: 0,
    page: 1,
    pageSize: 1,
    totalPages: 0,
    hasMore: false,
  };

  async createCheckoutSession(
    params: TagadaCheckoutSessionParams,
    options: RequestOptions,
  ): Promise<TagadaCheckoutSessionResult> {
    if (this.createCheckoutSessionError !== null) {
      throw this.createCheckoutSessionError;
    }

    this.checkoutSessions.push({ params, options });

    return { redirectUrl: this.nextRedirectUrl, checkoutToken: this.nextCheckoutToken };
  }

  async retrievePayment(paymentId: string): Promise<Payment> {
    this.retrievedPaymentIds.push(paymentId);

    return this.paymentLookup.get(paymentId) ?? tagadaPayment({ id: paymentId });
  }

  async createRefund(
    params: PaymentRefundParams,
    options: RequestOptions,
  ): Promise<unknown> {
    if (this.createRefundError !== null) {
      throw this.createRefundError;
    }

    this.refundCalls.push({ params, options });

    return this.nextRefundResult;
  }

  async createProduct(
    params: ProductCreateParams,
    options: RequestOptions,
  ): Promise<TagadaProductCreateResult> {
    this.productCreates.push({ params, options });
    const ordinal = this.productCreates.length;

    // Ids are DERIVED from the request so a test can assert that the right
    // variant id was mirrored back onto the right variant, rather than that
    // some opaque constant was stored.
    return {
      id: `prod_tagada_${ordinal}`,
      variants: params.variants.map((variant, variantIndex) => ({
        id: `var_tagada_${ordinal}_${variantIndex}`,
        name: variant.name,
        prices: variant.prices.map((_price, priceIndex) => ({
          id: `price_tagada_${ordinal}_${variantIndex}_${priceIndex}`,
        })),
      })),
    };
  }

  async updateProduct(productId: string, params: ProductUpdateParams): Promise<Product> {
    this.productUpdates.push({ id: productId, params });

    return this.productLookup.get(productId) ?? tagadaProduct({ id: productId });
  }

  async retrieveProduct(productId: string): Promise<Product> {
    this.retrievedProductIds.push(productId);

    return this.productLookup.get(productId) ?? tagadaProduct({ id: productId });
  }

  async listProducts(params: ProductListParams): Promise<TagadaList<Product>> {
    this.productListCalls.push(params);

    return this.productListResult;
  }

  async createWebhookEndpoint(params: WebhookCreateParams): Promise<Webhook> {
    this.webhookCreates.push(params);

    return tagadaWebhook({
      storeId: params.storeId,
      url: params.url,
      eventTypes: params.eventTypes,
    });
  }

  async listWebhookEndpoints(storeId: string): Promise<readonly Webhook[]> {
    this.webhookListCalls.push(storeId);

    return this.webhookLookup.get(storeId) ?? [];
  }

  async deleteWebhookEndpoint(
    id: string,
  ): Promise<{ readonly success: boolean; readonly id: string }> {
    this.deletedWebhookIds.push(id);

    return { success: true, id };
  }
}
