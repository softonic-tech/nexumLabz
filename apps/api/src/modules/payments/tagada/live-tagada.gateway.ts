import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import type { ServerEnv } from "@nexum/config";
import type { Logger } from "@nexum/observability";
import {
  Tagada,
  TagadaAPIError,
  TagadaConnectionError,
  TagadaError,
  TagadaRateLimitError,
  TagadaTimeoutError,
  type CheckoutInitParams,
  type Payment,
  type PaymentRefundParams,
  type Product,
  type ProductCreateParams,
  type ProductListParams,
  type ProductUpdateParams,
  type RequestOptions,
  type TagadaList,
  type Webhook,
  type WebhookCreateParams,
} from "@tagadapay/node-sdk";

import { SERVER_CONFIG } from "../../config/config.module";
import { LOGGER } from "../../observability/logger.module";
import {
  PaymentProviderRequestError,
  PaymentProviderUnavailableError,
  TagadaBootCheckFailedError,
} from "../payments.errors";
import type {
  TagadaCheckoutSessionParams,
  TagadaCheckoutSessionResult,
  TagadaGateway,
  TagadaProductCreateResult,
} from "./tagada.gateway";

/**
 * The subset of the `Tagada` client this adapter touches.
 *
 * This is a CONSTRAINT, not a re-modelling. Every parameter and return type is
 * imported from the SDK, and `_SdkSatisfiesSurface` below asserts that the real
 * `Tagada` class is assignable to it — so if the SDK renames a resource or
 * changes a signature, this file fails to compile rather than failing in
 * production.
 *
 * It exists so `createClient()` is an overridable seam. Without it, testing
 * that a boot check maps to `TagadaBootCheckFailedError`, or that a
 * `TagadaRateLimitError` from `products.create` becomes a
 * `PaymentProviderUnavailableError`, would require either a live network call
 * or an `as unknown as Tagada` cast on a stub. Both are forbidden here; the
 * whole reason a port exists is to make a checked double possible.
 */
export interface TagadaSdkSurface {
  readonly checkout: {
    createSession(
      params: CheckoutInitParams,
      opts?: RequestOptions,
    ): Promise<{ redirectUrl: string; checkoutToken: string | null }>;
  };
  readonly payments: {
    retrieve(paymentId: string, opts?: RequestOptions): Promise<Payment>;
    refund(params: PaymentRefundParams, opts?: RequestOptions): Promise<unknown>;
  };
  readonly products: {
    list(params: ProductListParams, opts?: RequestOptions): Promise<TagadaList<Product>>;
    create(
      params: ProductCreateParams,
      opts?: RequestOptions,
    ): Promise<{
      id: string;
      variants: Array<{ id: string; name: string; prices: Array<{ id: string }> }>;
    }>;
    update(
      productId: string,
      params: ProductUpdateParams,
      opts?: RequestOptions,
    ): Promise<Product>;
    retrieve(productId: string, opts?: RequestOptions): Promise<Product>;
  };
  readonly webhooks: {
    list(storeId: string, opts?: RequestOptions): Promise<Webhook[]>;
    create(params: WebhookCreateParams, opts?: RequestOptions): Promise<Webhook>;
    del(id: string, opts?: RequestOptions): Promise<{ success: boolean; id: string }>;
  };
}

/** Compile-time proof the surface is a faithful subset of the real client. */
type _SdkSatisfiesSurface = Tagada extends TagadaSdkSurface ? true : never;
const _surfaceHolds: _SdkSatisfiesSurface = true;
void _surfaceHolds;

/**
 * Exactly the environment this adapter reads — three keys, not the whole
 * `ServerEnv`.
 *
 * `SERVER_CONFIG` still provides a full `ServerEnv` at runtime and it satisfies
 * this type structurally, so nothing about the Nest wiring changes. What the
 * narrowing buys is the WEBHOOK BOOTSTRAP: `register-webhook.script.ts` exists
 * to obtain `TAGADA_WEBHOOK_SECRET`, and `loadServerConfig()` refuses to return
 * until that variable is already set. A script that had to hand `ServerEnv` to
 * this constructor could only do so with a cast. Three named keys it can
 * legitimately read from `process.env` instead.
 */
export type TagadaGatewayConfig = Pick<
  ServerEnv,
  "TAGADA_API_KEY" | "TAGADA_BASE_URL" | "TAGADA_STORE_ID" | "TAGADA_BOOT_CHECK"
>;

/**
 * A loggable, PII-free description of an SDK failure.
 *
 * `TagadaAPIError.raw` is DELIBERATELY ABSENT and must stay absent: it is the
 * decoded response body, which for a checkout or refund call carries customer
 * identifiers and, on some endpoints, card metadata. `requestId` is what
 * support actually asks for, and it is safe.
 */
export interface TagadaErrorDescription {
  /** The SDK class name — `TagadaAuthenticationError`, `TagadaTimeoutError`, … */
  readonly kind: string;
  readonly providerStatusCode: number | null;
  readonly requestId: string | null;
  readonly providerCode: string | null;
  /**
   * Whether an identical retry could plausibly succeed. Transport failures and
   * rate limits are retryable; a rejected request is not — the same request
   * gets the same rejection.
   */
  readonly retryable: boolean;
  readonly message: string;
}

/**
 * Classify an SDK failure without touching `raw`.
 *
 * NOTE THE NARROWING ORDER. `TagadaRateLimitError`, `TagadaValidationError`,
 * `TagadaAuthenticationError`, `TagadaPermissionError` and
 * `TagadaNotFoundError` ALL extend `TagadaAPIError`, so an `instanceof
 * TagadaAPIError` arm placed first would swallow every one of them and quietly
 * classify a 429 as non-retryable. The rate-limit check therefore comes first.
 */
export function describeTagadaError(error: unknown): TagadaErrorDescription {
  if (error instanceof TagadaRateLimitError) {
    return {
      kind: error.name,
      providerStatusCode: error.statusCode,
      requestId: error.requestId,
      providerCode: error.code,
      retryable: true,
      message: error.message,
    };
  }

  if (error instanceof TagadaAPIError) {
    return {
      kind: error.name,
      providerStatusCode: error.statusCode,
      requestId: error.requestId,
      providerCode: error.code,
      retryable: false,
      message: error.message,
    };
  }

  if (error instanceof TagadaConnectionError || error instanceof TagadaTimeoutError) {
    return {
      kind: error.name,
      providerStatusCode: null,
      requestId: null,
      providerCode: null,
      retryable: true,
      message: error.message,
    };
  }

  if (error instanceof TagadaError) {
    // An SDK error class we do not know about yet. Treating it as retryable is
    // the safe direction: the gateway has written nothing of ours, and every
    // mutating call carries an idempotency key, so a retry cannot double-charge.
    return {
      kind: error.name,
      providerStatusCode: null,
      requestId: null,
      providerCode: null,
      retryable: true,
      message: error.message,
    };
  }

  return {
    kind: "unknown",
    providerStatusCode: null,
    requestId: null,
    providerCode: null,
    retryable: false,
    message: error instanceof Error ? error.message : "a non-Error value was thrown",
  };
}

/**
 * Map an SDK failure onto one of this codebase's named errors.
 *
 * A NON-SDK ERROR IS RETURNED UNCHANGED. A `TypeError` out of this adapter is a
 * defect in our code, not a condition at the provider; dressing it up as
 * `PaymentProviderUnavailableError` would hand it to a retry queue that would
 * replay the same bug forever. Only the SDK's own taxonomy is translated.
 */
export function toPaymentProviderError(operation: string, error: unknown): Error {
  const described = describeTagadaError(error);

  if (described.kind === "unknown") {
    return error instanceof Error ? error : new Error(described.message);
  }

  if (described.retryable) {
    return new PaymentProviderUnavailableError(operation, described.message);
  }

  return new PaymentProviderRequestError(
    operation,
    described.providerStatusCode,
    described.providerCode,
    described.message,
  );
}

/**
 * The real TagadaPay adapter — the single place in the platform that constructs
 * a `Tagada` client.
 *
 * CONSTRUCTION IS LAZY, AND THAT IS LOAD-BEARING. Nest's testing module
 * `compile()` resolves every provider in the graph, so building the client in
 * the constructor would make `app.module.test.ts` — which asserts the whole
 * graph resolves with no external dependencies — depend on config it has no
 * reason to care about. Reachability is asserted in `onModuleInit`, which
 * `compile()` does not run but a real `listen()` does. Net effect: fail-fast in
 * production, inert in a DI test.
 *
 * There is deliberately NO `constructWebhookEvent` here and no import of
 * `constructEvent` — see the header of `tagada.gateway.ts`.
 */
@Injectable()
export class LiveTagadaGateway implements TagadaGateway, OnModuleInit {
  private client: TagadaSdkSurface | null = null;

  constructor(
    @Inject(SERVER_CONFIG) private readonly config: TagadaGatewayConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /**
   * Prove the credentials and the store id are real before serving traffic.
   *
   * A read, never a write: `listProducts` with the smallest possible page. The
   * worst possible moment to discover a bad API key is mid-payment.
   */
  async onModuleInit(): Promise<void> {
    // Local development without a TagadaPay account. The config schema refuses
    // this value in production, so the escape hatch cannot reach a deployment;
    // it is logged at WARN every boot because a developer who does not realise
    // the check is off will read the subsequent VariantNotMirroredError at
    // checkout as a bug in the catalog rather than an unconfigured provider.
    if (!this.config.TAGADA_BOOT_CHECK) {
      this.logger.warn(
        { operation: "bootCheck", storeId: this.config.TAGADA_STORE_ID },
        "TagadaPay boot check DISABLED (TAGADA_BOOT_CHECK=false). Credentials are unverified; any call to the CRM plane will fail at the point of use.",
      );
      return;
    }

    try {
      await this.sdk().products.list({
        storeId: this.config.TAGADA_STORE_ID,
        page: 1,
        per_page: 1,
      });
    } catch (error: unknown) {
      const described = describeTagadaError(error);
      this.logger.error(
        {
          operation: "bootCheck",
          storeId: this.config.TAGADA_STORE_ID,
          kind: described.kind,
          providerStatusCode: described.providerStatusCode,
          providerCode: described.providerCode,
          requestId: described.requestId,
        },
        "TagadaPay boot check failed",
      );

      throw new TagadaBootCheckFailedError(
        this.config.TAGADA_STORE_ID,
        described.message,
      );
    }
  }

  /**
   * Overridable seam. Tests substitute a `TagadaSdkSurface` stub; nothing else
   * may call this.
   */
  protected createClient(): TagadaSdkSurface {
    return new Tagada({
      apiKey: this.config.TAGADA_API_KEY,
      baseUrl: this.config.TAGADA_BASE_URL,
    });
  }

  private sdk(): TagadaSdkSurface {
    if (this.client === null) {
      this.client = this.createClient();
    }

    return this.client;
  }

  /**
   * Every outbound call funnels through here, so error translation and the
   * "never log `raw`" rule are enforced in ONE place rather than trusted to
   * eleven `catch` blocks.
   */
  private async run<T>(operation: string, call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error: unknown) {
      const described = describeTagadaError(error);
      this.logger.error(
        {
          operation,
          kind: described.kind,
          providerStatusCode: described.providerStatusCode,
          providerCode: described.providerCode,
          requestId: described.requestId,
          retryable: described.retryable,
        },
        "TagadaPay call failed",
      );

      throw toPaymentProviderError(operation, error);
    }
  }

  async createCheckoutSession(
    params: TagadaCheckoutSessionParams,
    options: RequestOptions,
  ): Promise<TagadaCheckoutSessionResult> {
    return this.run("createCheckoutSession", async () =>
      this.sdk().checkout.createSession(
        {
          storeId: params.storeId,
          items: params.items.map((item) => ({
            variantId: item.variantId,
            quantity: item.quantity,
          })),
          currency: params.currency,
          locale: params.locale,
          checkoutUrl: params.checkoutUrl,
          returnUrl: params.returnUrl,
          cartToken: params.cartToken,
          customerEmail: params.customerEmail,
          // `includeCheckoutToken` is deliberately omitted — the SDK sets the
          // correct string value itself, and passing `true` suppresses the
          // token. See TagadaCheckoutSessionParams.
        },
        options,
      ),
    );
  }

  async retrievePayment(paymentId: string): Promise<Payment> {
    return this.run("retrievePayment", async () => this.sdk().payments.retrieve(paymentId));
  }

  async createRefund(
    params: PaymentRefundParams,
    options: RequestOptions,
  ): Promise<unknown> {
    return this.run("createRefund", async () => this.sdk().payments.refund(params, options));
  }

  async createProduct(
    params: ProductCreateParams,
    options: RequestOptions,
  ): Promise<TagadaProductCreateResult> {
    return this.run("createProduct", async () =>
      this.sdk().products.create(params, options),
    );
  }

  async updateProduct(productId: string, params: ProductUpdateParams): Promise<Product> {
    return this.run("updateProduct", async () =>
      this.sdk().products.update(productId, params),
    );
  }

  async retrieveProduct(productId: string): Promise<Product> {
    return this.run("retrieveProduct", async () => this.sdk().products.retrieve(productId));
  }

  async listProducts(params: ProductListParams): Promise<TagadaList<Product>> {
    return this.run("listProducts", async () => this.sdk().products.list(params));
  }

  async createWebhookEndpoint(params: WebhookCreateParams): Promise<Webhook> {
    return this.run("createWebhookEndpoint", async () => this.sdk().webhooks.create(params));
  }

  async listWebhookEndpoints(storeId: string): Promise<readonly Webhook[]> {
    return this.run("listWebhookEndpoints", async () => this.sdk().webhooks.list(storeId));
  }

  async deleteWebhookEndpoint(
    id: string,
  ): Promise<{ readonly success: boolean; readonly id: string }> {
    return this.run("deleteWebhookEndpoint", async () => this.sdk().webhooks.del(id));
  }
}
