import type {
  CheckoutInitParams,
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

/**
 * Our checkout parameters — the ONE place this port re-models an SDK shape, and
 * the only exception to the "wrapper, not a re-modelling" rule the Stripe port
 * established.
 *
 * The reason is `CheckoutInitParams` itself. Every one of its fields is
 * optional, and it carries `[key: string]: unknown`. Both of the following
 * compile clean against it:
 *
 *     tagada.checkout.createSession({})                      // no store, no items
 *     tagada.checkout.createSession({ storeld: "store_x" })  // typo, silently ignored
 *
 * A type that accepts a bare `{}` for the call that decides what a customer is
 * charged provides no auditability at all, which is the second reason this port
 * exists. So the port narrows: the fields the checkout call requires are
 * REQUIRED here, and the index signature is gone. `LiveTagadaGateway` widens
 * back to `CheckoutInitParams`, and `_ParamsAreAssignable` below is a
 * compile-time proof that the widening is lossless.
 *
 * DO NOT add `includeCheckoutToken`. `Checkout.js` contains
 * `if (!query.includeCheckoutToken) { query.includeCheckoutToken = 'checkoutToken'; }`
 * — the SDK sets the correct STRING value whenever ours is falsy. Passing
 * `true` is truthy, short-circuits that branch, sends the literal `true`, and
 * suppresses the token.
 *
 * TWO DECLARATION DETAILS THAT ARE NOT STYLE — both verified with tsc. Getting
 * either wrong makes `_ParamsAreAssignable` below resolve to `never` and fails
 * the build:
 *
 *   1. THIS IS A `type` ALIAS, NOT AN `interface`. `CheckoutInitParams` carries
 *      `[key: string]: unknown`, and an interface is NOT assignable to a type
 *      with an index signature — interfaces get no implicit index signature,
 *      type aliases do.
 *   2. `items` IS A MUTABLE ARRAY. The SDK declares `items?: Array<…>`, and a
 *      `readonly T[]` is not assignable to `T[]`. The ELEMENT properties stay
 *      readonly, which is fine.
 */
export type TagadaCheckoutSessionParams = {
  readonly storeId: string;
  /**
   * Tagada prices these. An amount CANNOT be passed in — `CheckoutInitParams`
   * has no amount/price/total field of any kind, which is precisely why the
   * catalog mirror (`providerVariantId`) is load-bearing rather than a
   * convenience.
   */
  readonly items: { readonly variantId: string; readonly quantity: number }[];
  /** ISO-4217, UPPERCASE. Unlike Stripe, Tagada is not documented as lowercase-only. */
  readonly currency: string;
  /** `"es"` | `"en"` — our locale, carried into the hosted page. */
  readonly locale: string;
  /** The hosted checkout origin: `TAGADA_CHECKOUT_URL`. */
  readonly checkoutUrl: string;
  /**
   * Where the browser lands afterwards. A PROCESSING screen that polls — never
   * a success page. An order becomes PAID only via webhook.
   */
  readonly returnUrl: string;
  /** Our order id. The rank-2 correlation handle for inbound webhooks. */
  readonly cartToken: string;
  readonly customerEmail: string;
};

/**
 * Compile-time proof the narrow type is a strict subset of the SDK's. Never
 * remove: if it ever resolves to `never`, the SDK changed a field type under us
 * and the build fails at the line below rather than at a customer's checkout.
 */
type _ParamsAreAssignable = TagadaCheckoutSessionParams extends CheckoutInitParams
  ? true
  : never;
const _assignabilityHolds: _ParamsAreAssignable = true;
void _assignabilityHolds;

/** What `createSession` gives back, once the SDK has scraped the redirect. */
export interface TagadaCheckoutSessionResult {
  readonly redirectUrl: string;
  /**
   * `string | null` because the SDK does not receive this field — it parses it
   * out of the 302 `Location` query string inside a `try/catch`. A null token
   * is a HARD checkout failure: an order sent to a payment page with no
   * correlation handle cannot be matched to the webhook that pays it.
   */
  readonly checkoutToken: string | null;
}

/** What `createProduct` gives back — exactly the SDK's declared return shape. */
export interface TagadaProductCreateResult {
  readonly id: string;
  readonly variants: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly prices: ReadonlyArray<{ readonly id: string }>;
  }>;
}

/**
 * The ONLY surface through which this codebase talks to TagadaPay.
 *
 * Two reasons it is a port rather than a bare `Tagada` instance:
 *
 * 1. TESTABILITY WITHOUT CASTS. `Tagada` is a large concrete class of ~30
 *    resource properties; a test double for it would have to be forced into
 *    place with `as unknown as Tagada`. Depending on this narrow interface
 *    instead means the fake implements a real, checked contract — if a method
 *    signature drifts, the fake fails to compile rather than lying at runtime.
 *
 * 2. AUDITABILITY. Every outbound Tagada call the platform can make is listed
 *    here, in one file. Grepping for "what can we do to Tagada" has exactly one
 *    answer.
 *
 * Every parameter and return type is the SDK's own type, with the single,
 * documented exception of `TagadaCheckoutSessionParams` above. This is a
 * wrapper, not a re-modelling: nothing else here re-declares a Tagada shape, so
 * nothing else here can drift from one.
 *
 * WHAT IS DELIBERATELY ABSENT: a `constructWebhookEvent` method. The Stripe
 * port had one; this one must not. `tagada.webhooks.constructEvent<T = unknown>()`
 * verifies the signature and then `JSON.parse`s straight into whatever type the
 * caller names, with no validation whatsoever — and because `T` is inferrable
 * from the return position, a fabricated interface is assigned from it with
 * zero diagnostics. That is a "validate every external input" violation no lint
 * rule can catch. The SDK's honest primitive, `verifyCrmWebhookSignature`, is
 * not exported from the package and is unreachable through its `exports` map.
 * So verification lives in `payments/webhook/tagada-signature.ts` and parsing
 * lives in `payments/webhook/tagada-webhook.schemas.ts`: both ours, both tested.
 */
export interface TagadaGateway {
  // --- Checkout ------------------------------------------------------------

  /**
   * Open a hosted checkout session.
   *
   * Takes OUR narrow params type, not the SDK's `CheckoutInitParams` — see
   * `TagadaCheckoutSessionParams` for why that single exception exists. The
   * adapter widens it, and the widening is proven assignable at compile time.
   */
  createCheckoutSession(
    params: TagadaCheckoutSessionParams,
    options: RequestOptions,
  ): Promise<TagadaCheckoutSessionResult>;

  // --- Payments & refunds --------------------------------------------------

  retrievePayment(paymentId: string): Promise<Payment>;

  /**
   * Refunds. Note `paymentIds` is an ARRAY and `amount` is optional (partial
   * refund). `PaymentRefundParams` has no `reason` field but DOES have
   * `metadata`, so our full refund-reason vocabulary survives intact.
   *
   * RETURN TYPE IS `unknown` — that is the SDK's own declaration, not a
   * widening we chose. Nothing may consume this value directly;
   * `PaymentsService.refundOrder` parses it through `tagadaRefundResultSchema`
   * before touching the ledger.
   */
  createRefund(params: PaymentRefundParams, options: RequestOptions): Promise<unknown>;

  // --- Catalog mirror ------------------------------------------------------

  createProduct(
    params: ProductCreateParams,
    options: RequestOptions,
  ): Promise<TagadaProductCreateResult>;

  /**
   * Update a product's own fields. `ProductUpdateParams.name` is REQUIRED by
   * the SDK, so every update is a read-modify-write.
   *
   * THERE IS NO VARIANT- OR PRICE-LEVEL MUTATION METHOD ON THIS PORT because
   * the SDK ships none: `Products` exposes only `list`, `create`, `update`,
   * `retrieve`, and `ProductUpdateParams` has no `variants` field. Variants can
   * only be supplied at `create` time. Changing the price of an
   * already-mirrored variant therefore has no typed SDK path. Do not invent
   * one; do not reach past this port with a raw fetch.
   */
  updateProduct(productId: string, params: ProductUpdateParams): Promise<Product>;

  retrieveProduct(productId: string): Promise<Product>;

  listProducts(params: ProductListParams): Promise<TagadaList<Product>>;

  // --- Webhook endpoint registration (bootstrap only) ----------------------

  /**
   * Registering the endpoint is a ONE-OFF bootstrap action, never a request
   * handler. It is on the port so the auditability property above stays true.
   *
   * `Webhook.secret` returned here is the value that becomes
   * `TAGADA_WEBHOOK_SECRET`. The SDK validates `eventTypes` client-side and
   * throws a BARE `Error` (not a `TagadaError`) for an empty or unknown list.
   */
  createWebhookEndpoint(params: WebhookCreateParams): Promise<Webhook>;

  listWebhookEndpoints(storeId: string): Promise<readonly Webhook[]>;

  deleteWebhookEndpoint(
    id: string,
  ): Promise<{ readonly success: boolean; readonly id: string }>;
}

/**
 * DI token. A symbol rather than the interface name because `TagadaGateway` is
 * a TypeScript interface — it does not survive to runtime, so Nest has no
 * metadata to resolve it by.
 */
export const TAGADA_GATEWAY = Symbol("TAGADA_GATEWAY");
