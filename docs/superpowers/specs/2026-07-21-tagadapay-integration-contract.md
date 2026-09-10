# TagadaPay integration contract

> ## ⚠️ SUPERSEDED, 2026-09-09 — HISTORICAL ONLY, NOT BINDING
>
> The payment provider is **Whop**. The binding design lock is
> `2026-09-09-whop-integration-contract.md`; this document describes an
> integration that no longer exists in the codebase (`@tagadapay/node-sdk`,
> `payments/tagada/**`, `TAGADA_*`, the catalog mirror).
>
> **It is kept, not deleted, because most of the Whop design is the deliberate
> INVERSE of a constraint recorded here.** Three in particular are worth reading
> before touching payments, because each explains why the current code looks
> unlike what you might otherwise write:
>
> - **§0 E3** — a TagadaPay checkout item was `{ variantId, quantity }` with no
>   amount field, which is what made the catalog mirror load-bearing. Whop takes
>   the amount, so the mirror, `providerVariantId`, `ProductSyncService`, the
>   `catalog.*` outbox topics, `VariantNotMirroredError` and
>   `DiscountsUnsupportedError` are all gone.
> - **§0 E5/E6 and §4.2** — the SDK's honest verifier was unexported and its
>   public one was an unvalidated `JSON.parse`, so verification was reimplemented
>   in-repo. Whop's `unwrapWebhook` IS exported and IS honest, so that decision is
>   reversed; only the unchecked-generic half is still refused.
> - **§4.3 and §4.3.1** — the replay hole this document had to record as
>   unclosable (the CRM HMAC bound no timestamp). Whop signs
>   `{id}.{timestamp}.{body}` with a five-minute tolerance, so it is closed.
>
> Do not restore anything from this file. A "fix" that looks like the code
> described below is a regression.

**Status:** SUPERSEDED by `2026-09-09-whop-integration-contract.md`. Was: design lock, 2026-07-21, binding.
**Implements:** `2026-07-21-tagadapay-payment-gateway-design.md` (approved). Where that
spec settles a question, this document restates it and does not relitigate it. Where that
spec marks a question open, this document **closes** it from SDK type evidence and marks
the closure `RESOLVED` with the citation.

**This document is the single source of truth for implementation agents.** Every
signature, column name, schema, env var, string constant and file path below is
**verbatim**. If your implementation disagrees with this file, this file wins. If this
file is silent, ask — do not invent.

SDK under contract: `@tagadapay/node-sdk@3.13.0`, already installed at the workspace root.

---

## 0. Evidence ledger

Ten facts constrain everything downstream. Each is cited to a shipped file. Nothing in
this contract rests on a guess; where a fact is genuinely unavailable it is listed in §12
as a spike gate with a stated failure direction.

| # | Fact | Evidence |
| --- | --- | --- |
| E1 | `createSession` returns `checkoutToken: **string \| null**` — nullable, scraped out of the 302 `Location` query string. | `dist/resources/Checkout.d.ts:10-13`; `dist/resources/Checkout.js` (`url.searchParams.get('checkoutToken')` inside `try/catch`) |
| E2 | `CheckoutInitParams` has `[key: string]: unknown` and **every** field optional — `storeId`, `items`, `currency`, `checkoutUrl` included. A forgotten `storeId` or a typo'd key compiles. | `dist/types/checkout.d.ts:1-21` |
| E3 | Checkout items are `{ variantId, quantity }`. There is **no** amount, price or total field anywhere on `CheckoutInitParams`. | `dist/types/checkout.d.ts:3-6` |
| E4 | The CRM signature scheme is `X-TagadaPay-Signature: sha256=<hex>`, HMAC-SHA256 over the **raw body alone**. There is **no timestamp** in the signed material and **no timestamp header**. | `dist/utils/webhookVerification.js:6-17` |
| E5 | **`verifyCrmWebhookSignature` is not reachable from outside the package.** It is absent from the root `index.d.ts`, absent from `utils/index.d.ts`, and there is no `./utils` subpath in the `exports` map. Verified: `require('@tagadapay/node-sdk')` → `'verifyCrmWebhookSignature' in sdk === false`; deep import → `ERR_PACKAGE_PATH_NOT_EXPORTED`. | `dist/index.d.ts`, `dist/utils/index.d.ts`, `package.json` `exports`; runtime probe |
| E6 | `constructEvent<T = unknown>(...): T` verifies the signature, then `return JSON.parse(rawBody)` with **zero validation**. `T` is inferrable from the return position, so `const x: MyFantasyType = tagada.webhooks.constructEvent(...)` compiles clean. It is a silent unvalidated type assertion. It throws a **bare `Error`**, not a `TagadaError`. | `dist/resources/Webhooks.d.ts:33`, `dist/resources/Webhooks.js` |
| E7 | The SDK ships **no type at all** for a CRM webhook event body. `types/webhooks.d.ts` declares only the endpoint-*registration* record. Both other planes (`ProcessingWebhookEvent`, `DashboardEvent`) carry `id: string` on an `object: 'event'` envelope; the CRM event-log entity `AppEvent` carries `id`, `eventType`, `payload`, `createdAt`. | `dist/types/webhooks.d.ts`, `dist/types/events.d.ts:28-38`, `dist/dashboard/types.d.ts` |
| E8 | `cartToken?: string` exists **only** on `CheckoutInitParams`. One hit in the entire package. It appears on no response type — not `CheckoutSession`, not `Order`, not `Payment`. | `dist/types/checkout.d.ts:9` (sole occurrence) |
| E9 | CRM-plane money fields are bare `number` with **no unit documentation** — `Payment.amount`, `Order.totalAmount`, `ProductVariant.price`. The processing plane by contrast names its fields `amountMinor` and documents "amounts are cents". README examples (`amount: 4999`) imply minor units but do not state it. | `dist/types/payments.d.ts:131`, `dist/types/orders.d.ts:32`, `dist/types/partners.d.ts` |
| E10 | CRM API keys are `sk_crm_live_…` / `sk_crm_test_…`, **"legacy UUID accepted"**. Default `baseUrl` is `https://api.tagada.io/api/public/v1`. | `README.md:62`, `README.md:315` |

Two consequences that reshape the approved spec, both recorded as deviations in §4.3 and
§2.1:

- **Spec §"Webhook verification" step 4 is unimplementable as written** (E4). The
  mandated `X-TagadaPay-Timestamp` 5-minute window does not exist on this plane.
- **The SDK's own webhook helpers are unusable** (E5 + E6): the safe one is not exported,
  the exported one is a rule-#1 and rule-#2 hazard. We implement verification in-repo.

---

## 1. The `TagadaGateway` port

**Path:** `apps/api/src/modules/payments/tagada/tagada.gateway.ts`

Inherits the rationale of the deleted `stripe.gateway.ts` verbatim: testability without
casts, and one file that answers "what can this system do to Tagada". One rationale
**does not** carry over — "every type is the SDK's own, a wrapper not a re-modelling" —
and §2.1 records exactly why and where.

```ts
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
 * The ONLY surface through which this codebase talks to TagadaPay.
 *
 * Two reasons it is a port rather than a bare `Tagada` instance:
 *
 * 1. TESTABILITY WITHOUT CASTS. `Tagada` is a large concrete class of ~30 resource
 *    properties; a test double for it would have to be forced into place with
 *    `as unknown as Tagada`. Depending on this narrow interface instead means the fake
 *    implements a real, checked contract — a drifting signature fails to compile rather
 *    than lying at runtime.
 *
 * 2. AUDITABILITY. Every outbound Tagada call the platform can make is listed here, in
 *    one file.
 *
 * WHAT IS DELIBERATELY ABSENT: a `constructWebhookEvent` method. The Stripe port had one;
 * this one must not. `tagada.webhooks.constructEvent<T = unknown>()` verifies the
 * signature and then `JSON.parse`s straight into whatever type the caller names, with no
 * validation whatsoever — and because `T` is inferrable from the return position, a
 * fabricated interface is assigned from it with zero diagnostics. That is a rule-2
 * violation no lint rule can catch. The SDK's honest primitive,
 * `verifyCrmWebhookSignature`, is not exported from the package and is unreachable
 * through the `exports` map. So verification lives in
 * `payments/webhook/tagada-signature.ts` and parsing lives in
 * `payments/webhook/tagada-webhook.schemas.ts`, both ours, both tested.
 */
export interface TagadaGateway {
  // --- Checkout ------------------------------------------------------------

  /**
   * Open a hosted checkout session.
   *
   * Takes OUR narrow params type, not the SDK's `CheckoutInitParams`. See
   * `TagadaCheckoutSessionParams` for why that single exception to "SDK types only"
   * exists. The adapter widens it; the widening is proven assignable at compile time.
   *
   * `checkoutToken` is `string | null` because the SDK scrapes it out of a redirect URL
   * query parameter inside a `try/catch`. A null token is a HARD checkout failure — see
   * `PaymentsService.startCheckout`.
   */
  createCheckoutSession(
    params: TagadaCheckoutSessionParams,
    options: RequestOptions,
  ): Promise<{ readonly redirectUrl: string; readonly checkoutToken: string | null }>;

  // --- Payments & refunds --------------------------------------------------

  retrievePayment(paymentId: string): Promise<Payment>;

  /**
   * Refunds. Note `paymentIds` is an ARRAY and `amount` is optional (partial refund).
   *
   * RETURN TYPE IS `unknown` — that is the SDK's own declaration, not a widening we
   * chose. Nothing may consume this value directly; `PaymentsService.refundOrder` parses
   * it through `tagadaRefundResultSchema` before touching the ledger.
   */
  createRefund(params: PaymentRefundParams, options: RequestOptions): Promise<unknown>;

  // --- Catalog mirror ------------------------------------------------------

  createProduct(
    params: ProductCreateParams,
    options: RequestOptions,
  ): Promise<{
    readonly id: string;
    readonly variants: ReadonlyArray<{
      readonly id: string;
      readonly name: string;
      readonly prices: ReadonlyArray<{ readonly id: string }>;
    }>;
  }>;

  /**
   * Update a product's own fields. `ProductUpdateParams.name` is REQUIRED by the SDK, so
   * every update is a read-modify-write.
   *
   * THERE IS NO VARIANT- OR PRICE-LEVEL MUTATION METHOD ON THIS PORT because the SDK
   * ships none: `Products` exposes only `list`, `create`, `update`, `retrieve`, and
   * `ProductUpdateParams` has no `variants` field. Variants can only be supplied at
   * `create` time. Changing the price of an already-mirrored variant therefore has no
   * typed SDK path — see §12 spike gate S4. Do not invent one; do not reach past this
   * port with a raw fetch.
   */
  updateProduct(productId: string, params: ProductUpdateParams): Promise<Product>;

  retrieveProduct(productId: string): Promise<Product>;

  listProducts(params: ProductListParams): Promise<TagadaList<Product>>;

  // --- Webhook endpoint registration (bootstrap only) ----------------------

  /**
   * Registering the endpoint is a ONE-OFF bootstrap action run from
   * `apps/api/src/modules/payments/tagada/register-webhook.script.ts`, never from a
   * request handler. It is on the port so the auditability property above stays true.
   *
   * `Webhook.secret` returned here is the value that becomes `TAGADA_WEBHOOK_SECRET`.
   * The SDK validates `eventTypes` client-side and throws a BARE `Error` (not a
   * `TagadaError`) for an empty or unknown list.
   */
  createWebhookEndpoint(params: WebhookCreateParams): Promise<Webhook>;
  listWebhookEndpoints(storeId: string): Promise<readonly Webhook[]>;
  deleteWebhookEndpoint(id: string): Promise<{ readonly success: boolean; readonly id: string }>;
}
```

**The script named above SHIPS**, run as `pnpm tagada:register-webhook -- --url <https url>`
(`--delete <id>` to remove an endpoint). Two properties of it are load-bearing:

- **It does NOT call `loadServerConfig()`.** That function validates the whole environment
  and exits when anything is missing — including `TAGADA_WEBHOOK_SECRET`, which is the
  value the script exists to produce. It would require its own output. It validates, with
  zod, exactly the three variables it reads. This is the one call site that provably cannot
  route through `libs/config`, and it is still validated at the boundary.
- **It constructs `LiveTagadaGateway`, not a bare `new Tagada(...)`.** The port's
  auditability property — every outbound TagadaPay call this codebase can make is listed in
  one file — is only true if the bootstrap obeys it. To make that possible without a cast,
  the gateway's injected config is narrowed to
  `TagadaGatewayConfig = Pick<ServerEnv, "TAGADA_API_KEY" | "TAGADA_BASE_URL" | "TAGADA_STORE_ID">`;
  `SERVER_CONFIG` still supplies a full `ServerEnv` and satisfies it structurally, so no
  Nest wiring changes.

`Webhook.secret` is written with `process.stdout.write`, never through the logger — which
redacts `tagadaWebhookSecret` by path precisely because a value routed through a shipping
log pipeline lives in an aggregator forever. The subscribed event list is spread from
`HANDLED_EVENT_TYPES` with a `satisfies readonly WebhookEventType[]`, so subscribing to
fewer types than the service handles is a compile error rather than an order that silently
never leaves `AWAITING_PAYMENT`.

```ts

/**
 * DI token. A symbol rather than the interface name because `TagadaGateway` is a
 * TypeScript interface — it does not survive to runtime, so Nest has no metadata to
 * resolve it by.
 */
export const TAGADA_GATEWAY = Symbol("TAGADA_GATEWAY");
```

### 1.1 `TagadaCheckoutSessionParams` — the one deliberate re-modelling

Same file, above the interface.

```ts
/**
 * Our checkout parameters — the ONE place this port re-models an SDK shape, and the only
 * exception to the "wrapper, not a re-modelling" rule the Stripe port established.
 *
 * The reason is `CheckoutInitParams` itself. Every one of its fields is optional, and it
 * carries `[key: string]: unknown`. Both of the following compile clean against it:
 *
 *     tagada.checkout.createSession({})                        // no store, no items
 *     tagada.checkout.createSession({ storeld: "store_x" })    // typo, silently ignored
 *
 * A type that accepts a bare `{}` for the call that decides what a customer is charged
 * provides no auditability at all, which is the second reason this port exists. So the
 * port narrows: the four fields the approved spec's checkout call requires are REQUIRED
 * here, and the index signature is gone. `LiveTagadaGateway` widens back to
 * `CheckoutInitParams`, and `_ParamsAreAssignable` below is a compile-time proof that
 * the widening is lossless.
 *
 * DO NOT add `includeCheckoutToken`. `Checkout.js` contains
 * `if (!query.includeCheckoutToken) { query.includeCheckoutToken = 'checkoutToken'; }` —
 * the SDK sets the correct STRING value whenever ours is falsy. Passing `true` is truthy,
 * short-circuits that branch, sends the literal `true`, and suppresses the token.
 *
 * TWO DECLARATION DETAILS THAT ARE NOT STYLE — both verified with tsc. Getting either
 * wrong makes `_ParamsAreAssignable` below resolve to `never` and fails the build:
 *
 *   1. THIS IS A `type` ALIAS, NOT AN `interface`. `CheckoutInitParams` carries
 *      `[key: string]: unknown`, and an interface is NOT assignable to a type with an
 *      index signature — interfaces get no implicit index signature, type aliases do.
 *   2. `items` IS A MUTABLE ARRAY. The SDK declares `items?: Array<…>`, and a
 *      `readonly T[]` is not assignable to `T[]`. The ELEMENT properties stay readonly,
 *      which is fine.
 */
export type TagadaCheckoutSessionParams = {
  readonly storeId: string;
  /** Tagada prices these. An amount cannot be passed in — see §0 E3. */
  readonly items: { readonly variantId: string; readonly quantity: number }[];
  /** ISO-4217, UPPERCASE. Unlike Stripe, Tagada is not documented as lowercase-only. */
  readonly currency: string;
  /** `"es"` | `"en"` — our locale, carried into the hosted page. */
  readonly locale: string;
  /** The hosted checkout origin: `TAGADA_CHECKOUT_URL`. */
  readonly checkoutUrl: string;
  /** Where the browser lands afterwards. A PROCESSING screen that polls — never a success page. */
  readonly returnUrl: string;
  /** Our order id. The correlation fallback — see §3. */
  readonly cartToken: string;
  readonly customerEmail: string;
};

/** Compile-time proof the narrow type is a strict subset of the SDK's. Never remove. */
type _ParamsAreAssignable = TagadaCheckoutSessionParams extends CheckoutInitParams
  ? true
  : never;
const _assignabilityHolds: _ParamsAreAssignable = true;
void _assignabilityHolds;
```

> **Verified, not assumed.** The block above was compiled against
> `@tagadapay/node-sdk@3.13.0` under the repo's full strict flag set (`strict`,
> `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`,
> `noFallthroughCasesInSwitch`, `noImplicitReturns`, `skipLibCheck: false`,
> `module: commonjs`) — **tsc exit 0**. The `interface` form and the `readonly`-array form
> were each compiled too, and both produce
> `error TS2322: Type 'true' is not assignable to type 'never'`.
>
> If `_ParamsAreAssignable` ever resolves to `never`, the SDK changed a field type under
> us and the build fails at that line. That is the intent. Fix the narrow type; never
> delete the proof.

### 1.2 `LiveTagadaGateway`

**Path:** `apps/api/src/modules/payments/tagada/live-tagada.gateway.ts`

Mandatory properties:

- `@Injectable()`, constructor-injects `SERVER_CONFIG` and `LOGGER`.
- Constructs exactly one client:
  `new Tagada({ apiKey: config.TAGADA_API_KEY, baseUrl: config.TAGADA_BASE_URL })`.
- `implements OnModuleInit`. `onModuleInit` asserts the store is reachable with
  `listProducts({ storeId: config.TAGADA_STORE_ID, page: 1, per_page: 1 })` and rethrows
  as `TagadaBootCheckFailedError`. A misconfigured key must kill the boot, not the first
  checkout.
- `createCheckoutSession` widens as follows and **nothing else**:

```ts
async createCheckoutSession(
  params: TagadaCheckoutSessionParams,
  options: RequestOptions,
): Promise<{ redirectUrl: string; checkoutToken: string | null }> {
  return this.client.checkout.createSession(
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
      // `includeCheckoutToken` is deliberately omitted — see TagadaCheckoutSessionParams.
    },
    options,
  );
}
```

- Every method wraps SDK failures: catch, `instanceof TagadaAPIError` /
  `TagadaRateLimitError` / `TagadaValidationError` / `TagadaConnectionError` /
  `TagadaTimeoutError` narrowing, log `requestId`, rethrow as the corresponding
  `payments.errors.ts` error. **Never** log `raw`.
- **No** `constructWebhookEvent`, and **no** import of `constructEvent`.

### 1.3 `FakeTagadaGateway`

**Path:** `apps/api/src/modules/payments/testing/fake-tagada.gateway.ts`
(the deleted `testing/payments.fakes.ts` `FakeStripeGateway` moves here.)

- `implements TagadaGateway`, zero casts, zero `any`.
- Records every call as
  `RecordedGatewayCall<TParams> = { readonly params: TParams; readonly options: RequestOptions | undefined }`
  (renamed from `RecordedStripeCall`).
- Exposes a settable `nextCheckoutToken: string | null` so the **null-token** path is
  directly testable. Default `"chk_test_tok_000000"`.

Object builders move to `apps/api/src/modules/payments/testing/tagada-objects.ts`:
`tagadaPayment()`, `tagadaProduct()`, `tagadaProductCreateResult()`,
`tagadaRefundResult()`. Each returns the SDK's own type where one exists.

---

## 2. Checkout

`checkout.service.ts` is untouched. `CheckoutPaymentsPort = Pick<PaymentsService,
"startCheckout">` is untouched. Do not couple either to Tagada.

### 2.1 `PaymentsService.startCheckout(orderId)` — required sequence

1. Load order; `OrderNotFoundError` / `OrderNotPayableError` as today.
2. Load lines. Build `items` as
   `lines.map((l) => ({ variantId: l.providerVariantId, quantity: l.quantity }))`.
3. **Sync gate — new, and load-bearing.** If any line has `providerVariantId === null`,
   throw `VariantNotMirroredError(sku)`. Per the approved spec, an unmirrored variant
   cannot be purchased and sync failure is an outage. Failing here yields a clear error
   instead of a hosted page missing a line.
4. **The local-total invariant survives, with a changed meaning.** Keep
   `chargedTotal(order, lines) !== order.grandTotal → CheckoutTotalMismatchError`. It no
   longer predicts what the gateway will charge (E3 — Tagada prices from its own catalog);
   it now proves our own row is internally consistent before we hand a customer to a
   payment page. The check that Tagada charged the right amount is §6, at the webhook.
5. Call `createCheckoutSession` with `idempotencyKey: this.idempotencyKey("checkout",
   order.id, order.grandTotal)` — unchanged derivation, unchanged rationale.
6. **`checkoutToken === null` → throw `CheckoutTokenMissingError(order.orderNumber)`.**
   Never persist an order that has been sent to a payment page with no correlation
   handle; the resulting webhook would be unattributable and the order would hang in
   `AWAITING_PAYMENT` forever.
7. In one transaction: `linkCheckoutToken(order.id, checkoutToken)`,
   `recordPaymentAttempt({ …, providerPaymentId: null })`, transition to
   `AWAITING_PAYMENT` guarded by `isRedundantTransition`, `appendOrderEvent`.
8. Return `{ orderNumber, checkoutUrl: redirectUrl }`.

Deleted with no replacement: `buildLineItems`, `buildDiscounts`, `createOneOffCoupon`,
`paymentIntentIdOf`, `stripeCurrency`, `STRIPE_REFUND_REASON`, `CHECKOUT_TTL_SECONDS`.

- **Discounts.** There is no coupon primitive on this plane and no way to pass an amount
  (E3). An order carrying `discountTotal > 0` therefore **cannot** be checked out in this
  pass: throw `DiscountsUnsupportedError(order.orderNumber)`. Silently dropping the
  discount would overcharge a customer; silently keeping it would guarantee a
  `PAYMENT_MISMATCH` on every discounted order. Promotions are explicitly out of scope
  per the approved spec.
- **Refund reasons.** `PaymentRefundParams` has no `reason` field but **does** have
  `metadata?: Record<string, string>`. Our full `RefundReason` vocabulary goes there
  intact — strictly better than the Stripe path, which had to coarsen it.

### 2.2 `refundOrder` — required changes only

Orchestration, ordering rationale, ceiling recomputation, `runInTransaction` re-read and
ledger writes are **unchanged**. Three changes:

```ts
const raw = await this.tagada.createRefund(
  {
    paymentIds: [payment.providerPaymentId],
    amount: requested,
    metadata: {
      orderId: order.id,
      orderNumber: order.orderNumber,
      nexumReason: request.reason,
    },
  },
  { idempotencyKey: this.idempotencyKey("refund", order.id, order.refundedTotal, requested) },
);

// `createRefund` returns `unknown` — the SDK's own declaration. Parse before use.
const refund = tagadaRefundResultSchema.parse(raw);
```

with, in `apps/api/src/modules/payments/tagada/tagada-refund.schema.ts`:

```ts
/**
 * `payments.refund` is declared `Promise<unknown>` by the SDK, so there is no typed
 * refund id to read. The shape below is the MINIMUM we need and is deliberately
 * tolerant: `id` may live at the top level or under `refund`/`refunds[0]`, and it may be
 * absent entirely — in which case `providerRefundId` is stored as null and the refund is
 * still recorded, because the money moved regardless of what the response looked like.
 * Narrow this the moment spike gate S3 captures a real response.
 */
export const tagadaRefundResultSchema = z
  .object({
    id: z.string().min(1).max(128).optional(),
    refund: z.object({ id: z.string().min(1).max(128) }).optional(),
    refunds: z.array(z.object({ id: z.string().min(1).max(128) })).optional(),
  })
  .transform((value) => ({
    providerRefundId: value.id ?? value.refund?.id ?? value.refunds?.[0]?.id ?? null,
  }));
```

`RefundResponse.refundId` becomes `string | null`. `libs/contracts` follows (§8).

---

## 3. Order correlation — `RESOLVED`

> Approved spec, open question 1: *"persist the returned `checkoutToken` and correlate
> inbound webhooks by it. Verify the webhook payload actually carries it. If it does not,
> use `cartToken` to carry our order id and confirm it round-trips."*

**Resolution: send both, accept either, and backfill a third.** The types cannot prove
which one round-trips (E1, E7, E8), so the design does not depend on knowing.

### 3.1 What we send

Every `createCheckoutSession` call sends **both** correlation keys:

- `cartToken = order.id` — our order UUID. Typed, transmitted (the SDK serialises every
  defined param into the `/checkout/init` query string), free.
- and we persist what comes back: `checkoutToken` → `order.providerCheckoutToken`.

We do **not** send `metadata`. `CheckoutInitParams` has no typed `metadata` field; passing
one would ride the `[key: string]: unknown` index signature, which compiles while
guaranteeing nothing. Rule 2 forbids buying a static type that was not earned at runtime.

### 3.2 What we accept

`resolveOrder` tries these in **exactly this order** and stops at the first hit:

| # | Key on the flattened payload | Column matched | Why this rank |
| --- | --- | --- | --- |
| 1 | `checkoutToken` | `order.providerCheckoutToken` | The spec's primary. Directly returned by `createSession` and persisted before the customer ever reaches the payment page, so it cannot lose a race with the webhook. |
| 2 | `cartToken` | `order.id` | Our own UUID, round-tripped. Independent of anything Tagada mints, so it survives even if `checkoutToken` is null-scraped or absent from the payload. |
| 3 | `orderId` (Tagada's) | `order.providerOrderId` | Backfilled — see below. The only field guaranteed present on a `Payment` (`dist/types/payments.d.ts:130`), so it is the key that later payment-scoped events carry. |

```ts
export type ProviderOrderReference =
  | { readonly kind: "checkoutToken"; readonly id: string }
  | { readonly kind: "cartToken"; readonly id: string }
  | { readonly kind: "providerOrderId"; readonly id: string };
```

### 3.3 Backfill — the rule that makes rank 3 work

On **every** successfully correlated event, if the payload carried a Tagada `orderId` and
`order.providerOrderId IS NULL`, write it, inside the same transaction:

```ts
if (payload.orderId !== undefined && order.providerOrderId === null) {
  await tx.linkProviderOrder(order.id, payload.orderId);
}
```

This is what lets a later `payment/refunded` or dispute event — which may carry only
Tagada's own ids — still find our order. `linkProviderOrder` is a no-op when the column is
already set; it never overwrites.

### 3.4 Unmatched events

An event that matches none of the three is **not** an error and **not** a 4xx. Log at
`warn` with all three attempted keys, return `{ status: "unmatched" }`, ACK 200. Tagada
sends whatever the store is subscribed to, including events for checkouts we did not
originate; a non-2xx would put them in a retry loop forever.

> **Honest limit.** Nothing in the SDK types proves any of these three keys appears in a
> CRM webhook body (E7, E8). The design is robust to that: it needs *one* of three to
> survive, and rank 2 is a value we mint ourselves. Spike gate S1 (§12) settles which
> ones actually arrive. Because all three are `.optional()` in the schema, a captured
> delivery can only ever **narrow** this contract, never invalidate it.

---

## 4. Webhook verification sequence

**Endpoint:** `POST /webhooks/tagada`. `@Public()` — it authenticates by signature, not by
session, which makes the signature check the entire security boundary.

### 4.0 RECORDED DEVIATION — path-scoped raw body, not the global `rawBody: true` flag

**This clause originally read:** "`NestFactory.create(AppModule, { rawBody: true })` in
`apps/api/src/main.ts` stays. Losing it presents as 'every webhook 400s', and it is the
single most common integration defect."

**The implementation does not do that, and the deviation is accepted.** `main.ts` creates
the app WITHOUT the flag and instead mounts `createRawBodyMiddleware()` on
`TAGADA_WEBHOOK_PATH` only, before `setGlobalPrefix` and before Nest installs its JSON
parser.

Why it is better, not merely different:

- **Blast radius.** The global flag buffers a raw copy of EVERY request body in the
  process, for every endpoint, when exactly one route needs it.
- **Bounded.** The middleware caps at 1 MiB. The global flag inherits whatever the body
  parser is configured with.
- **The path cannot drift.** `TAGADA_WEBHOOK_PATH` is derived from
  `TAGADA_WEBHOOK_ROUTE`, the same constant the controller is declared with, in
  `apps/api/src/common/api-paths.ts`. Two hand-written strings that must agree is the
  failure mode this clause was worried about; one derived constant removes it.
- **The original hazard is preserved.** Losing the middleware still presents as a
  distinguishable `400 RAW_BODY_UNAVAILABLE` (§4.1 step 1), not as a signature error, and
  `app.module.test.ts` asserts the mount path while `raw-body.test.ts` covers the
  middleware itself.

**Why this is written down at all.** This file states that where it and the code disagree,
this file wins. §4.3 and §5.3 record their deviations explicitly; this one did not, so the
declared source of truth and the shipped bootstrap disagreed silently — which is the exact
failure mode a design lock exists to prevent, regardless of which side is technically
better.

### 4.1 The sequence — non-negotiable, in this order

| # | Step | Failure |
| --- | --- | --- |
| 1 | `request.rawBody` is a `Buffer` | `400 RAW_BODY_UNAVAILABLE` + `logger.error` naming `{ rawBody: true }`. Distinguished from a bad signature deliberately: a generic signature error sends the next person debugging in exactly the wrong direction. |
| 2 | `X-TagadaPay-Signature` present and non-empty | `400 MISSING_SIGNATURE` |
| 3 | Header starts with `sha256=` | `400 INVALID_SIGNATURE` |
| 4 | `HMAC-SHA256(secret, rawBody)` hex, compared with `crypto.timingSafeEqual`. Never `===`. | `400 INVALID_SIGNATURE`, reason logged at `warn`, response body generic — an attacker probing signatures learns nothing. |
| 5 | `JSON.parse(rawBody.toString("utf8"))` inside `try/catch` | `400 MALFORMED_BODY` |
| 6 | `tagadaWebhookEnvelopeSchema.safeParse` (§5) | **`200`**, `{ status: "unparsable" }`, `logger.error` + alert. See §5.3. |
| 7 | Body-derived freshness window, ±300 s, **only when the payload carries a timestamp** | `200`, `{ status: "stale" }`, logged at `warn`. See §4.3. |
| 8 | Dedupe **inside the same transaction as the state change**, via `ProviderEvent` (§7) | Duplicate → `200`, `{ status: "duplicate" }` |
| 9 | Act | — |

Steps 1–4 are the security boundary. Steps 5–9 run only on bytes whose authenticity is
already established.

### 4.2 The verifier

**Path:** `apps/api/src/modules/payments/webhook/tagada-signature.ts`

```ts
import { createHmac, timingSafeEqual } from "node:crypto";

const PREFIX = "sha256=";

/**
 * Verify a TagadaPay CRM webhook signature.
 *
 * WHY THIS IS OURS AND NOT THE SDK'S. The SDK ships exactly the right primitive —
 * `verifyCrmWebhookSignature` in `dist/utils/webhookVerification.js` — and does not
 * export it: it is absent from the root `index.d.ts`, absent from `utils/index.d.ts`, and
 * `package.json` declares no `./utils` subpath, so a deep import fails at runtime with
 * ERR_PACKAGE_PATH_NOT_EXPORTED. The only public path to it is
 * `tagada.webhooks.constructEvent`, which additionally does an unvalidated `JSON.parse`
 * into a caller-named generic. This function is byte-for-byte equivalent to the SDK's
 * implementation and is covered by its own suite.
 *
 * Takes the RAW bytes deliberately. Tagada signs the exact byte sequence it sent; a
 * Buffer that has been through JSON.parse/JSON.stringify has different key order and
 * whitespace and will never verify.
 */
export function verifyTagadaSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (signatureHeader === undefined || !signatureHeader.startsWith(PREFIX)) {
    return false;
  }

  const provided = Buffer.from(signatureHeader.slice(PREFIX.length), "hex");
  const expected = createHmac("sha256", secret).update(rawBody).digest();

  // timingSafeEqual throws on a length mismatch, which a malformed hex header produces.
  if (provided.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(provided, expected);
}
```

#### 4.2.1 AMENDMENT — the header must be canonical BEFORE it is decoded

The listing above (and the SDK's own unexported implementation it mirrors) accepts a
**malleable** header. `Buffer.from(str, "hex")` is a lenient decoder: it stops at the first
non-hex pair and returns what it already decoded. Verified against the exact algorithm:

| Header | Old result |
| --- | --- |
| `sha256=<64 correct hex>` | `true` — correct |
| `sha256=<64 correct hex>zz` | `true` — trailing garbage discarded |
| `sha256=<64 correct hex>!!` | `true` |
| `sha256=<same digest, UPPERCASE>` | `true` |
| odd-length digest | `true` |

There is **no forgery impact** — the caller must already hold a valid signature for these
exact bytes. What it costs is canonicality: one authentic delivery has unboundedly many
valid header strings, so anything that ever keys on the header (a WAF rule, an edge dedupe
cache, a log-based duplicate detector) is trivially evaded, and the endpoint accepts inputs
the vendor would never emit.

**Shipped:** the digest must match `/^[0-9a-f]{64}$/` before a byte is decoded, exposed as
`isCanonicalTagadaSignature(header)` so the controller can log *why* a rejection happened
without re-deriving the rule. The length guard before `timingSafeEqual` stays as
belt-and-braces, so relaxing the regex later cannot silently reintroduce the throw.

**Lowercase-only is a decision with a stated risk.** Node's `digest("hex")` emits
lowercase, the SDK's own verifier is built on it, and Stripe/GitHub/Shopify all emit
lowercase — but TagadaPay's *sender* is unobserved. If a real delivery is ever rejected,
the log shows `canonical: false` with a 64-character digest, which names the cause
immediately, and relaxing to `/^[0-9a-fA-F]{64}$/` is then a one-line change made on
evidence. Validate against the sandbox (S1) before production.

### 4.3 DEVIATION — spec step 4, the replay window

> Approved spec: *"Reject if `X-TagadaPay-Timestamp` is outside a 5-minute window
> (replay)."*

**That header does not exist.** The CRM HMAC is computed over the raw body alone
(`dist/utils/webhookVerification.js:10`), no timestamp is bound into the signed material,
and `grep -rn 'Timestamp' dist/` finds nothing for this plane. The other plane does it
properly — `verifyProcessingWebhookSignature(rawBody, header, secret,
toleranceSeconds = 300)` over `t=<unix>,v1=<hmac("<t>.<rawBody>")>` — but that is the
payfac plane and requires separate onboarding (§12 S5).

**Replacement, and why it is equivalent in strength:** the window is enforced on a
timestamp **inside the body**. That value is covered by the HMAC, so an attacker replaying
a captured delivery cannot advance it without invalidating the signature — precisely the
property Stripe's `t=` parameter provides, obtained the same way. It requires parsing
first, which is why step 7 sits after step 6; parsing an already-verified body is safe.

Because no timestamp field is *guaranteed* to exist (E7), the check is conditional:
`occurredAt` present → enforce ±300 s; absent → skip and log once at `warn`.

```ts
/**
 * REPLAY DEFENCE — READ THIS BEFORE WEAKENING ANY OF IT.
 *
 * The approved spec mandates an `X-TagadaPay-Timestamp` header with a 5-minute window.
 * That header does not exist on the CRM plane: the HMAC covers the raw body ALONE, and
 * the SDK ships no timestamp handling for this plane at all. A captured CRM delivery is
 * therefore replayable indefinitely as far as the transport is concerned.
 *
 * Two things stand between that and a double-applied payment:
 *
 *   1. This window, enforced on a timestamp INSIDE the signed body. Because the value is
 *      covered by the HMAC an attacker cannot advance it, which makes it exactly as
 *      strong as Stripe's `t=` parameter. It is CONDITIONAL: the SDK ships no CRM event
 *      type, so we cannot require a field we have not proven exists.
 *   2. The ProviderEvent table (§7), which is the ONLY unconditional defence — and whose
 *      criticality is therefore higher here than the approved spec assumed.
 *
 * If spike gate S1 shows no timestamp field in real deliveries, this check is dead weight
 * and ProviderEvent is load-bearing alone. Say so here; do not delete the comment.
 */
const REPLAY_WINDOW_SECONDS = 300;
```

#### 4.3.1 The residual hole, stated plainly

`isStale(undefined) === false`, and both `occurredAt` and `createdAt` are `.optional()`.
So a signed delivery that never carried a timestamp bypasses the window unconditionally,
and an attacker cannot be made to add one — adding a field invalidates the HMAC. **The
5-minute window mandated by the approved spec is therefore not met for that class of
delivery, and calling the deviation "recorded" does not make the hole not exist.**

What actually covers it, and the ordering matters:

1. **`provider_event`, and only because the derived key is now stable** (§7.1). Before
   that amendment a timestamp-less, id-less replay produced a *new* key every time the
   sender restamped it, so the sole remaining defence was itself absent. It is now
   content-addressed, so an identical replay collides.
2. **`FOR UPDATE` on the correlated order** (§7.2), which makes the per-handler
   idempotency the design leans on hold under concurrency rather than merely usually.
3. **Retention.** `provider_event` has no TTL and no pruning job anywhere in the repo.
   That is deliberate on this plane: pruning a row is re-opening the replay window for the
   event it described. Do not add a cleanup cron without replacing the defence first.

Where the window IS enforceable it is enforced correctly — `Math.abs`, so a future-dated
event is rejected too, and every timestamp present is checked rather than only the
preferred one. Spike gate S1 closes this: if real deliveries carry a timestamp, make it
required and the hole shuts; if they do not, this check is dead weight and points 1-3 are
the whole defence.

---

## 5. Inbound payload schemas

**Path:** `apps/api/src/modules/payments/webhook/tagada-webhook.schemas.ts`

### 5.1 Envelope flattening

Three known Tagada envelope shapes nest their body differently: `AppEvent` under
`payload`, `ProcessingWebhookEvent` and `DashboardEvent` under `data.object`. The SDK
declares none of them for the CRM plane (E7). Rather than guess one, flatten and read a
single view.

```ts
/**
 * Merge the three envelope layouts TagadaPay is known to use into one flat view.
 *
 * The SDK ships no CRM event type (§0 E7), so we cannot know which layout arrives.
 * `AppEvent` nests under `payload`; the processing and dashboard planes nest under
 * `data.object`. Inner layers win over outer ones — a nested `id` is the event object's
 * own id, which is more specific than anything a wrapper repeats.
 *
 * PURE AND TOTAL. Takes `unknown`, never throws, returns a plain record. Anything that is
 * not an object contributes nothing.
 */
export function flattenTagadaEnvelope(input: unknown): Record<string, unknown> {
  const asRecord = (value: unknown): Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? { ...(value as Record<string, unknown>) }
      : {};

  const root = asRecord(input);
  const data = asRecord(root["data"]);
  const dataObject = asRecord(data["object"]);
  const payload = asRecord(root["payload"]);

  return { ...root, ...data, ...dataObject, ...payload };
}
```

`(value as Record<string, unknown>)` after a `typeof`/`null`/`Array.isArray` narrowing is
a widening of a value already proven to be a non-null non-array object. It is not an
`any`, not an unchecked assertion, and not a rule-1 violation. It appears exactly once in
the codebase, here.

### 5.2 The schemas

```ts
import { z } from "zod";

/** Slash-format CRM event types this system acts on. Everything else is ACKed and ignored. */
export const HANDLED_EVENT_TYPES = [
  "payment/succeeded",
  "payment/failed",
  "payment/rejected",
  "payment/refunded",
  "order/paid",
  "order/failed",
  "order/refunded",
] as const;

export const handledEventTypeSchema = z.enum(HANDLED_EVENT_TYPES);
export type HandledEventType = z.infer<typeof handledEventTypeSchema>;

/**
 * The correlation keys, all optional, at least one required.
 *
 * `.optional()` on all three is deliberate and is the reason a captured live delivery can
 * only narrow this contract, never invalidate it: nothing in the SDK types proves which
 * of the three a CRM webhook carries (§3). The `.refine` is what turns "we do not know
 * which" into "we will not act on none".
 */
export const correlationSchema = z
  .object({
    checkoutToken: z.string().min(1).max(255).optional(),
    cartToken: z.string().min(1).max(255).optional(),
    orderId: z.string().min(1).max(128).optional(),
  })
  .refine(
    (value) =>
      value.checkoutToken !== undefined ||
      value.cartToken !== undefined ||
      value.orderId !== undefined,
    { message: "Event carries no usable correlation key (checkoutToken, cartToken, orderId)" },
  );

/**
 * Money, as reported by Tagada.
 *
 * `.int()` IS THE UNIT ASSERTION. The CRM plane documents no unit for `Payment.amount`
 * (§0 E9) — unlike the processing plane, which names its fields `amountMinor`. We treat
 * it as integer minor units, matching our own ledger, and refuse a float outright. If
 * Tagada in fact reports major units, `49.99` fails `.int()` and `4999` vs a `499900`
 * expectation fails the equality in §6 — either way EVERY order lands in
 * PAYMENT_MISMATCH on the first live transaction. That is the correct failure direction:
 * loud, immediate, unmissable, and no money is misapplied. DO NOT add a configurable
 * scale factor to "fix" it; a scale factor is a knob that can silently disable the only
 * check standing between us and a mispriced charge.
 */
export const reportedAmountSchema = z.number().int().nonnegative().max(2_147_483_647);

export const tagadaWebhookEnvelopeSchema = z.object({
  /** Vendor event id when present — the ProviderEvent primary key. See §7. */
  id: z.string().min(1).max(128).optional(),

  /** Slash-format on the CRM plane. Unknown values are ACKed and ignored, not rejected. */
  type: z.string().min(1).max(64),

  /** ISO-8601. Drives the §4.3 replay window when present. */
  occurredAt: z.string().datetime({ offset: true }).optional(),
  createdAt: z.string().datetime({ offset: true }).optional(),

  checkoutToken: z.string().min(1).max(255).optional(),
  cartToken: z.string().min(1).max(255).optional(),
  orderId: z.string().min(1).max(128).optional(),

  paymentId: z.string().min(1).max(128).optional(),
  status: z.string().min(1).max(64).optional(),

  amount: reportedAmountSchema.optional(),
  currency: z.string().length(3).optional(),

  refundedAmount: reportedAmountSchema.optional(),

  card: z
    .object({
      brand: z.string().min(1).max(32).optional(),
      last4: z.string().length(4).optional(),
    })
    .strict()
    .optional(),

  failureCode: z.string().min(1).max(64).optional(),
  failureMessage: z.string().min(1).max(500).optional(),
});

export type TagadaWebhookEnvelope = z.infer<typeof tagadaWebhookEnvelopeSchema>;

/** `payment/succeeded` and `order/paid` may only settle an order if these are present. */
export const settlementSchema = tagadaWebhookEnvelopeSchema
  .pick({ amount: true, currency: true })
  .required();
```

### 5.3 RECORDED DEVIATION — `.strict()` on the envelope

Rule 2 mandates `.strict()` on request schemas. `tagadaWebhookEnvelopeSchema` uses zod's
default `.strip()`. This is a deliberate, reviewed exception and is the **only** one in
the integration. It must carry this comment verbatim:

```ts
/**
 * `.strip()` (zod default), NOT `.strict()` — a recorded exception to engineering rule 2.
 *
 * `.strict()` exists for OUR request DTOs, where we own the shape and an unknown field is
 * either an attack or a client bug. This envelope's shape is owned by TagadaPay, ships no
 * type in the SDK (§0 E7), and has not been captured from a live delivery. `.strict()`
 * here means the first additive field TagadaPay ever ships turns every inbound payment
 * notification into a rejection and stalls every order in AWAITING_PAYMENT — a
 * self-inflicted outage triggered by a change we cannot see coming and did not cause.
 *
 * `.strip()` delivers the property the rule exists to guarantee: NOTHING UNVALIDATED
 * REACHES A HANDLER, because every field a handler reads is one this schema declared and
 * parsed. Unknown keys are dropped at the boundary, not trusted.
 *
 * The visibility `.strict()` would have bought is bought instead by
 * `logUnknownEnvelopeKeys` in tagada-webhook.controller.ts, which warns once per unseen
 * top-level key. An additive vendor field is visible within minutes and breaks nothing.
 *
 * Every OTHER schema in this file — and every nested object — is `.strict()`.
 */
```

`logUnknownEnvelopeKeys(parsedInput, flattened)` diffs the flattened keys against
`tagadaWebhookEnvelopeSchema.shape` and logs at `warn` once per process per unseen key.

A **verified** body that fails `safeParse` returns **200** with `{ status: "unparsable" }`
plus `logger.error` and a `notifications` outbox row. It does not 400: a 400 triggers
vendor retries of a payload we will keep failing on, and the correct outcome is one loud
alert with the order visibly stuck in `AWAITING_PAYMENT`, not a retry storm.

---

## 6. Amount verification and `PAYMENT_MISMATCH`

### 6.1 The rule — exact

For `payment/succeeded` and `order/paid` only:

```
SETTLE ⟺ parsed.amount !== undefined
      ∧ parsed.currency !== undefined
      ∧ parsed.currency.toUpperCase() === order.currency
      ∧ toMinor(parsed.amount) === order.grandTotal
```

Anything else → `PAYMENT_MISMATCH`. Three mismatch reasons, recorded on the order event
and the alert:

| Reason | Condition |
| --- | --- |
| `AMOUNT_ABSENT` | `amount` or `currency` missing from the payload |
| `AMOUNT_DIFFERS` | integers differ |
| `CURRENCY_DIFFERS` | currency codes differ |

**Absence is never agreement.** An event that does not say what was charged cannot prove
the right amount was charged, so it may not settle an order. This is the direct
consequence of the approved spec's resolution: "treat the webhook's reported amount as
untrusted input".

`order.grandTotal` is our own recomputed total and remains authoritative. `toMinor` is
`@nexum/contracts`'s branded constructor; the schema's `.int()` already guarantees it
cannot throw here, which is intentional belt-and-braces.

### 6.2 What `PAYMENT_MISMATCH` does

Inside the dedupe transaction, all of it or none of it:

**Does:**
- `setOrderStatus(order.id, "PAYMENT_MISMATCH")` (guarded by `assertTransition`).
- `recordPaymentAttempt` / `updatePaymentByProviderId` with status `SUCCEEDED` and the
  **reported** amount — the ledger must show what Tagada says *and* what we say.
- `appendOrderEvent({ type: "payment.mismatch", isInternal: false, message: \`Tagada reported ${reported} ${reportedCurrency}; order total is ${order.grandTotal} ${order.currency} (${reason})\` })`.
- `enqueue("notifications", { kind: "payment-mismatch", orderId, orderNumber, reportedAmount, reportedCurrency, expectedAmount, expectedCurrency, reason, providerPaymentId })`.

**Does NOT:**
- `markOrderPaid` — the order is not paid.
- `commitReservationsForOrder` — stock is not sold.
- `releaseReservationsForOrder` — money may well have moved; releasing risks overselling.
  **Stock stays reserved and held until an operator resolves the order.** State this in a
  comment; it is the non-obvious half of the decision.
- Enqueue `order-confirmation`, `payment-receipt`, `invoice-pdf` or `order-fulfilment`.
  Nothing customer-facing and nothing gap-free-numbered fires on an unreconciled payment.

### 6.3 State-machine placement

`PAYMENT_MISMATCH` is **non-terminal and operator-resolved**.

- **In:** `PENDING`, `AWAITING_PAYMENT`.
- **Out:** `PAID` (operator, after reconciliation), `REFUNDED`, `CANCELLED`, `FAILED`.

A webhook may enter it. **Only an operator, through the orders admin surface, may leave
it.** Enforced by adding to `isRedundantTransition` in `order-state.port.ts`:

```ts
// An order parked in PAYMENT_MISMATCH is awaiting a HUMAN. A later `payment/succeeded`
// — a retry, or a second attempt at the same wrong amount — must never quietly promote
// it to PAID; that would erase the discrepancy the state exists to surface.
if (target === "PAID" && current === "PAYMENT_MISMATCH") {
  return true;
}
```

---

## 7. `ProviderEvent` dedupe identity — `RESOLVED`

> Approved spec, open question 2: *"If the payload exposes a unique event id, use it as
> the primary key. If it genuinely does not, fall back to a composite of
> `(eventType, paymentId, status, timestamp)` and document the weakness in code."*

**Resolution: both, decided per event, and recorded per row.** The SDK ships no CRM event
envelope (E7), so neither branch can be ruled out from types. Both are implemented; the
`derived` boolean column records which was used, making the answer a one-line query
against production instead of an assumption.

**Path:** `apps/api/src/modules/payments/webhook/provider-event-id.ts`

```ts
import { createHash } from "node:crypto";

import type { TagadaWebhookEnvelope } from "./tagada-webhook.schemas";

export interface ProviderEventKey {
  readonly id: string;
  /** False when TagadaPay supplied the id; true when we synthesised it. */
  readonly derived: boolean;
}

/**
 * The dedupe identity for one inbound CRM webhook.
 *
 * PREFERRED PATH — a vendor-supplied `id`. Used verbatim. The idempotency guarantee is
 * then exactly as strong as the Stripe integration's was: TagadaPay assigns one id per
 * logical event, every redelivery repeats it, and the primary-key violation inside the
 * transaction collapses the duplicate atomically.
 *
 * FALLBACK PATH — a composite, per the approved spec: sha256 over
 * (eventType, paymentId, status, timestamp), prefixed `derived:`.
 *
 * ==========================================================================
 * THE FALLBACK IS WEAKER THAN A REAL EVENT ID. READ THIS BEFORE RELYING ON IT.
 * ==========================================================================
 *
 * A composite key is a fingerprint of an event's CONTENT, not an identity assigned by the
 * sender. Three specific ways it is weaker:
 *
 *   1. IT IS NOT STABLE ACROSS REDELIVERY. If TagadaPay re-sends the same logical event
 *      with a regenerated timestamp, the fingerprint differs and the event is applied a
 *      SECOND TIME. Deduplication is silently absent in exactly the case it exists for.
 *
 *   2. IT COLLIDES ON GENUINELY DISTINCT EVENTS. Two real events with the same type,
 *      payment, status and second-resolution timestamp — two identical partial refunds
 *      issued in the same second, say — produce one key, and the SECOND IS SILENTLY
 *      DISCARDED as a duplicate. Both directions of error are live at once.
 *
 *   3. IT DEGRADES WHEN FIELDS ARE ABSENT. Every input is `.optional()` (the SDK proves
 *      none of them exist), and an absent field contributes an empty string. A payload
 *      carrying only `type` yields a key shared by every event of that type.
 *
 * WHY THIS IS SURVIVABLE, AND ONLY WHY. Every handler is INDEPENDENTLY idempotent —
 * `isRedundantTransition` plus the order state machine make a re-applied `paid` a logged
 * no-op rather than a second settlement, and refunds reconcile by DIFFERENCE against
 * `order.refundedTotal` rather than by addition. The dedupe table is the first line of
 * defence, not the only one. That is precisely why weakening either handler idempotency
 * or the state machine is forbidden while any row in `provider_event` has
 * `derived = true`.
 *
 * MEASURE IT, DO NOT ASSUME IT:
 *
 *     SELECT derived, count(*) FROM provider_event GROUP BY derived;
 *
 * A zero count for `true` means TagadaPay supplies ids and this entire fallback is dead
 * code that should be deleted along with this comment. A non-zero count means the
 * weaknesses above are LIVE IN PRODUCTION and the composite must be escalated with
 * TagadaPay support (see spike gate S1). Do not delete this comment while that count is
 * unknown.
 */
export function providerEventKey(event: TagadaWebhookEnvelope): ProviderEventKey {
  if (event.id !== undefined) {
    return { id: event.id, derived: false };
  }

  const material = [
    event.type,
    event.paymentId ?? "",
    event.status ?? "",
    event.occurredAt ?? event.createdAt ?? "",
  ].join("");

  // 8 + 56 = 64 characters, inside the column width with room to spare.
  return {
    id: `derived:${createHash("sha256").update(material).digest("hex").slice(0, 56)}`,
    derived: true,
  };
}
```

The repository method becomes:

```ts
runOnceForEvent(
  event: { readonly id: string; readonly type: string; readonly derived: boolean },
  apply: (tx: PaymentsWriter) => Promise<void>,
): Promise<boolean>;
```

The `provider_event` INSERT stays **inside** the same transaction as the state change.
This is strictly stronger than a check-then-write, which races against the vendor's own
retries — and per §4.3 it is now the **only** unconditional replay defence, so it may not
be relaxed to an advisory check under any circumstances.

### 7.1 AMENDMENT — no timestamp in the fallback material, and field boundaries are explicit

The composite frozen above is **superseded**. The shipped material is a labelled,
JSON-encoded tuple of `(type, checkoutToken, cartToken, orderId, paymentId, status, amount,
currency, refundedAmount)` — **no timestamp at all**. Two defects forced it, both measured
against real Postgres rather than argued:

1. **A timestamp in a dedupe key defeats the key.** A dedupe identity has to be stable
   across redelivery, and redelivery is exactly when a sender is most likely to stamp a
   fresh time. The same logical `payment/succeeded`, posted twice one second apart with no
   vendor `id`, produced two `provider_event` rows and was applied twice. Deduplication was
   absent in precisely the case it exists for — on the plane where, per §4.3, this table is
   the only unconditional replay defence there is.
2. **`.join("")` had no separator.** `(paymentId "ab", status "c")` and
   `(paymentId "a", status "bc")` hashed identically, so a genuine second event was silently
   discarded as a duplicate. Labelled JSON encoding makes every boundary unambiguous.

Dropping the timestamp does not simply trade one failure for the other. The collision the
timestamp was there to break — two identical partial refunds in the same second — is broken
instead by `refundedAmount`, which TagadaPay reports as a **cumulative** total (that is how
`reconcileRefund` consumes it), so a second refund necessarily reports a strictly larger
figure. And where a collision does still occur, refund reconciliation converges on the
provider's cumulative figure rather than adding a delta, so a discarded event is re-derived
from the next one.

### 7.2 AMENDMENT — the dedupe table was never sufficient on its own

§7 as written implied `provider_event` plus per-handler idempotency covered replay and
concurrency. **It did not, and the gap was measured.** `payment/succeeded` and `order/paid`
describe the SAME settlement and carry DIFFERENT ids, so the dedupe table correctly does not
collapse them. The thing that must collapse them is `isRedundantTransition` — a
read-then-write on `order.status`, which under Postgres' default READ COMMITTED is a TOCTOU
window. Fired concurrently, both transactions read `AWAITING_PAYMENT` and both committed:
two `payment.succeeded` order events, **two invoice allocate-and-render jobs — two gap-free
invoice numbers for one order** — two fulfilment jobs and six emails.

**Required, and now part of this contract:** `findOrderByProviderReference` takes a
`SELECT "id" … FOR UPDATE` row lock on the order it correlates to, inside the dedupe
transaction. Correlation is the one place every webhook path passes through, so the lock
cannot be forgotten by a handler added later. It is what makes the per-handler idempotency
this section relies on actually hold. Removing it is forbidden for the same reason
relaxing the dedupe INSERT is.

The related write-side defect: `recordSettlementPayment` did `findPaymentByProviderId` →
`recordPaymentAttempt`, a check-then-insert with no lock, so two racing settlements sharing
a `paymentId` both inserted and the loser raised P2002 out of the transaction as a **500 on
an authentic, correctly-signed delivery** — the retry storm §4.1 forbids. It is now a single
`upsertSettlementPayment` (INSERT … ON CONFLICT). Note the coupling: that accidental unique
constraint was the only thing masking the double-apply above in the same-`paymentId` case,
so fixing either alone makes things worse. Both are covered by
`apps/api-e2e/src/tagada-webhook-dedupe.spec.ts`.

The §7 audit query gains a filter, because `recordUnparsable` now writes `derived: true`
rows of its own:

```sql
SELECT derived, count(*) FROM provider_event
WHERE type <> 'webhook/unparsable' GROUP BY derived;
```

---

## 8. Schema diffs

### 8.1 `libs/db/prisma/schema.prisma`

Migrations have never been applied and no production data exists. **Edit
`20260720000000_init/migration.sql` in place**; do not write an `ALTER` migration. The
migration commit message must say `pnpm db:reset` is required for existing local
databases — the outbox topic rename (§8.4) orphans rows.

```diff
 enum OrderStatus {
   PENDING
   AWAITING_PAYMENT
   PAID
+  PAYMENT_MISMATCH
   FULFILLING
   SHIPPED
   DELIVERED
   CANCELLED
   REFUNDED
   PARTIALLY_REFUNDED
   FAILED
 }

 enum PaymentProvider {
-  STRIPE
+  TAGADA
 }
```

```diff
 model Product {
-  stripeProductId String? @unique
+  providerProductId String? @unique
 }

 model ProductVariant {
-  stripePriceId String? @unique
+  providerVariantId String? @unique
 }

 model VariantPriceHistory {
-  /// Stripe Prices are IMMUTABLE: a change creates a new Price and archives the
-  /// old. This column records which Stripe Price this row corresponds to.
-  stripePriceId String?
+  /// The TagadaPay variant this historical price corresponds to. Note the SDK exposes
+  /// no variant- or price-level mutation, so a price change has no in-place update
+  /// path — see integration contract §12 S4.
+  providerVariantId String?
 }

 model Order {
-  stripeCheckoutSessionId String? @unique
+  /// Correlation rank 1: the token returned by `checkout.createSession`. NOT NULL by the
+  /// time a customer sees a payment page — startCheckout refuses to proceed without it.
+  providerCheckoutToken String? @unique
+  /// Correlation rank 3: TagadaPay's own order id, BACKFILLED on the first correlated
+  /// webhook. Never overwritten. See integration contract §3.3.
+  providerOrderId String? @unique

-  /// Optimistic concurrency: out-of-order Stripe webhooks race each other.
+  /// Optimistic concurrency: out-of-order provider webhooks race each other.
   version Int @default(0)
 }

 model Payment {
-  provider PaymentProvider @default(STRIPE)
+  provider PaymentProvider @default(TAGADA)
-  stripePaymentIntentId String? @unique
-  stripeChargeId        String? @unique
+  providerPaymentId     String? @unique
+  providerTransactionId String? @unique
 }

 model Refund {
-  stripeRefundId String? @unique
+  providerRefundId String? @unique
 }

 model Dispute {
-  stripeDisputeId String @unique
+  providerDisputeId String @unique
 }
```

```diff
-/// Stripe event dedupe. The INSERT happens INSIDE the same transaction as the
-/// state change, so a unique violation aborts the duplicate atomically —
-/// strictly stronger than a check-then-write, which races against a retry.
-model StripeEvent {
-  id          String   @id @db.VarChar(64)
-  type        String   @db.VarChar(64)
-  processedAt DateTime @default(now())
-
-  @@index([type])
-  @@map("stripe_event")
-}
+/// Provider webhook dedupe. The INSERT happens INSIDE the same transaction as the state
+/// change, so a unique violation aborts the duplicate atomically — strictly stronger
+/// than a check-then-write, which races against the vendor's own retries.
+///
+/// TagadaPay's CRM plane binds NO timestamp into the webhook signature, so this table is
+/// the only unconditional replay defence in the system (integration contract §4.3).
+model ProviderEvent {
+  /// A vendor-supplied event id, or a `derived:<sha256>` composite. 128 chars, not 64:
+  /// no CRM event type ships in the SDK, so no vendor id length is knowable, and silent
+  /// truncation of a dedupe key is a duplicate payment.
+  id   String @id @db.VarChar(128)
+  type String @db.VarChar(64)
+
+  /// FALSE when TagadaPay supplied the id; TRUE when we synthesised a composite.
+  /// `SELECT derived, count(*) FROM provider_event GROUP BY derived` answers, from
+  /// production, whether the weaker fallback documented in provider-event-id.ts is live.
+  derived Boolean @default(false)
+
+  processedAt DateTime @default(now())
+
+  @@index([type])
+  @@index([derived])
+  @@map("provider_event")
+}
```

### 8.2 `20260720000000_init/migration.sql`

- `CREATE TYPE "PaymentProvider" AS ENUM ('TAGADA');`
- `"OrderStatus"` gains `'PAYMENT_MISMATCH'`, positioned immediately after `'PAID'`.
- Seven column renames plus two new `Order` columns.
- `CREATE TABLE "provider_event"` with `id VARCHAR(128) PRIMARY KEY`, `type VARCHAR(64)`,
  `derived BOOLEAN NOT NULL DEFAULT false`, `processedAt TIMESTAMP(3) NOT NULL DEFAULT
  CURRENT_TIMESTAMP`.
- Unique indexes renamed: `product_providerProductId_key`,
  `product_variant_providerVariantId_key`, `order_providerCheckoutToken_key`,
  `order_providerOrderId_key`, `payment_providerPaymentId_key`,
  `payment_providerTransactionId_key`, `refund_providerRefundId_key`,
  `dispute_providerDisputeId_key`; plus `provider_event_type_idx`,
  `provider_event_derived_idx`.

### 8.3 `20260720000100_invariants_sequences_grants/migration.sql`

Line ~187: `EXECUTE 'REVOKE UPDATE, DELETE ON "stripe_event" FROM nexum_app'` →
`"provider_event"`. **This fails at migrate time, not compile time.** It is the single
easiest thing in this contract to miss.

### 8.4 Outbox topic

`STRIPE_SYNC_TOPIC = "stripe-sync"` → `PROVIDER_SYNC_TOPIC = "provider-sync"`, exported
from `product-sync.service.ts`. It is a **value persisted into `outbox_message.topic`**
and the worker registers a consumer under the same name; `apps/worker/src/worker.module.ts`
must change in lockstep.

### 8.5 `libs/db/src/client.ts`

Line 53: re-export `ProviderEvent` in place of `StripeEvent`.

---

## 9. `libs/contracts`

`type:contract`, depends on nothing but zod. These fields are **serialised to the
dashboard**, so this is a cross-cutting break, not an internal rename.

`enums.ts`:

```diff
 export const orderStatusSchema = z.enum([
   "PENDING",
   "AWAITING_PAYMENT",
   "PAID",
+  "PAYMENT_MISMATCH",
   "FULFILLING",
   ...
 ]);

 export const ORDER_STATUS_TRANSITIONS = {
-  PENDING: ["AWAITING_PAYMENT", "CANCELLED", "FAILED"],
-  AWAITING_PAYMENT: ["PAID", "CANCELLED", "FAILED"],
+  PENDING: ["AWAITING_PAYMENT", "CANCELLED", "FAILED", "PAYMENT_MISMATCH"],
+  AWAITING_PAYMENT: ["PAID", "CANCELLED", "FAILED", "PAYMENT_MISMATCH"],
+  // Non-terminal and operator-resolved. A webhook may ENTER this state; only a human
+  // may leave it (integration contract §6.3).
+  PAYMENT_MISMATCH: ["PAID", "REFUNDED", "CANCELLED", "FAILED"],
   ...
 };

-export const paymentProviderSchema = z.enum(["STRIPE"]);
+export const paymentProviderSchema = z.enum(["TAGADA"]);
```

`commerce.ts`: `stripePaymentIntentId` → `providerPaymentId`, `stripeChargeId` →
`providerTransactionId`, `stripeRefundId` → `providerRefundId`. `RefundResponse.refundId`
becomes nullable (§2.2). Comments naming "Stripe-hosted Checkout URL" retargeted.

---

## 10. Environment

### 10.1 `libs/config/src/schema.ts`

```diff
-    // --- Stripe ------------------------------------------------------------
-    STRIPE_SECRET_KEY: z.string().min(1).startsWith("sk_"),
-    STRIPE_WEBHOOK_SECRET: z.string().min(1).startsWith("whsec_"),
-    /** Pinned, never "latest": an unpinned API version changes payload shapes under you. */
-    STRIPE_API_VERSION: z.string().min(1),
+    // --- TagadaPay ---------------------------------------------------------
+    /**
+     * CRM API key. NO PREFIX CHECK: the README documents `sk_crm_live_…` /
+     * `sk_crm_test_…` but adds "legacy UUID accepted", so `startsWith("sk_crm_")` would
+     * reject a key the API honours. The live/test discriminator is enforced in the
+     * production guard below instead, where it can fail closed without locking anyone out
+     * of development.
+     */
+    TAGADA_API_KEY: z.string().min(20),
+    TAGADA_STORE_ID: z.string().min(1),
+    /**
+     * The CRM webhook endpoint secret, as returned by `webhooks.create()` in
+     * `Webhook.secret`. No prefix is documented for this plane — `whsec_` belongs to the
+     * PROCESSING plane and asserting it here would reject a valid CRM secret.
+     */
+    TAGADA_WEBHOOK_SECRET: secret("TAGADA_WEBHOOK_SECRET"),
+    /** Hosted checkout origin, passed as `checkoutUrl` on every session. */
+    TAGADA_CHECKOUT_URL: z.string().url(),
+    /** SDK default, per README:315. Overridable for sandbox. */
+    TAGADA_BASE_URL: z.string().url().default("https://api.tagada.io/api/public/v1"),
```

Production guard, replacing the Stripe one:

```ts
if (env.NODE_ENV === "production") {
  // A production build wired to a Tagada TEST key takes real orders that never settle.
  // Catch it at boot, not at the first refund request.
  if (env.TAGADA_API_KEY.startsWith("sk_crm_test_")) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["TAGADA_API_KEY"],
      message: "Refusing to boot production with a TagadaPay TEST CRM key",
    });
  }

  // A legacy UUID key is accepted by the API (README:62) but carries NO live/test
  // discriminator, so the check above cannot see through it. Fail closed rather than
  // hope: production must use an explicitly-scoped `sk_crm_live_` key.
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(env.TAGADA_API_KEY)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["TAGADA_API_KEY"],
      message:
        "A legacy UUID TagadaPay key carries no live/test discriminator and cannot be " +
        "verified as a live key. Rotate to an sk_crm_live_ key before production.",
    });
  }
}
```

The `EMAIL_TRANSPORT`, `TURNSTILE_SECRET_KEY` and plaintext-origin production guards are
untouched.

### 10.2 `libs/config/src/load.ts`

`LOGGABLE_KEYS`: drop `STRIPE_API_VERSION`; add `TAGADA_STORE_ID`, `TAGADA_BASE_URL`,
`TAGADA_CHECKOUT_URL`. `TAGADA_API_KEY` and `TAGADA_WEBHOOK_SECRET` are **absent** from
the allowlist and therefore redacted — asserted by `load.test.ts`.

### 10.3 `libs/observability/src/logger.ts`

Redaction path list: `"stripeSecretKey"` → `"tagadaApiKey"`, `"*.tagadaApiKey"`,
`"tagadaWebhookSecret"`, `"*.tagadaWebhookSecret"`. Keep `"*.client_secret"`.

### 10.4 `.env.example`

```
# --- TagadaPay ---------------------------------------------------------------
# CRM key. sk_crm_test_… in dev; production refuses to boot with a test key or a
# legacy UUID key.
TAGADA_API_KEY=sk_crm_test_placeholder
TAGADA_STORE_ID=store_placeholder
# From webhooks.create() -> Webhook.secret. STAGING MUST HAVE ITS OWN SIGNING SECRET:
# sharing one with production means a staging endpoint can be replayed at production.
TAGADA_WEBHOOK_SECRET=change_me_at_least_32_chars_of_entropy
TAGADA_CHECKOUT_URL=https://checkout.tagadapay.com
TAGADA_BASE_URL=https://api.tagada.io/api/public/v1
```

---

## 11. File manifest and agent lanes

**Lanes are disjoint by file.** No file appears in two lanes. Where a lane must call
something another lane owns, the signature is frozen in this document — code against the
contract, not against the other lane's output. Lanes A–F may run fully in parallel; G runs
last.

### Lane A — shared libraries (contracts, config, testing, observability)

| Action | Path |
| --- | --- |
| edit | `libs/contracts/src/lib/enums.ts` (+ `enums.test.ts`) |
| edit | `libs/contracts/src/lib/commerce.ts` (+ tests) |
| edit | `libs/contracts/src/lib/ops.ts` (comment) |
| edit | `libs/config/src/schema.ts` |
| edit | `libs/config/src/load.ts` |
| edit | `libs/config/src/load.test.ts` |
| **create** | `libs/testing/src/tagada-webhook.ts` |
| delete | `libs/testing/src/stripe-webhook.ts` |
| edit | `libs/testing/src/index.ts`, `libs/testing/src/index.test.ts` |
| edit | `libs/observability/src/logger.ts` |
| edit | `.env.example` |

`libs/testing/src/tagada-webhook.ts` — required exports, and it must **produce bytes the
real verifier verifies**; that design principle is the most important thing carried over
from the deleted file:

```ts
export interface SignedWebhook {
  /** Exact bytes to POST. Must reach the controller UNPARSED. */
  readonly payload: string;
  /** Value for the `X-TagadaPay-Signature` header. */
  readonly signature: string;
}
export interface BuildWebhookOptions {
  readonly type: string;
  readonly body: Readonly<Record<string, unknown>>;
  readonly secret: string;
  /** Omit to test the derived-composite dedupe path. */
  readonly id?: string;
  /** ISO-8601. Override to test the §4.3 replay window. */
  readonly occurredAt?: string;
}
export function buildSignedTagadaEvent(options: BuildWebhookOptions): SignedWebhook;
export function buildForgedTagadaEvent(o: Omit<BuildWebhookOptions, "secret">): SignedWebhook;
export const TEST_TAGADA_WEBHOOK_SECRET = "tagada_test_secret_for_unit_tests_only_32ch";
```

Signature construction: `sha256=` + `createHmac("sha256", secret).update(payload,
"utf8").digest("hex")`, where `payload` is the `JSON.stringify` output that is also
returned — re-serialising it downstream breaks the signature, which is exactly the failure
this fake exists to catch. There is **no** `api_version` field and no
`PINNED_STRIPE_API_VERSION` counterpart; the SDK exposes no API-version pin for this plane.

#### RECORDED DEVIATION — the shipped helper's shape

The block above froze an options-object signature. **The shipped
`libs/testing/src/tagada-webhook.ts` differs**, and the deviation is accepted:

| Frozen above | Shipped |
| --- | --- |
| `buildSignedTagadaEvent(options: BuildWebhookOptions)` | `buildSignedTagadaEvent(event: Readonly<Record<string, unknown>>, secret = TEST_TAGADA_WEBHOOK_SECRET)` |
| `interface SignedWebhook { payload, signature }` | `interface SignedTagadaWebhook { payload, signature, rawBody }` |
| `TEST_TAGADA_WEBHOOK_SECRET = "tagada_test_secret_for_unit_tests_only_32ch"` | `"tgd_whsec_test_secret_for_unit_tests_only_0123456789"` |

Why the shipped form was kept:

- `BuildWebhookOptions` split the event body into `{ type, body, id?, occurredAt? }`, which
  means a suite testing an envelope FIELD (a missing `checkoutToken`, a nested `data.object`
  layout) has to reach into `body` while `type` and `id` live outside it — two places to
  write one JSON document. Passing the whole event is what the correlation, layering and
  dedupe suites actually need.
- `rawBody` is additive and load-bearing: `verifyTagadaSignature` takes a `Buffer`, and a
  helper that returned only a string would have every call site do `Buffer.from(...)` — one
  more place to accidentally re-encode the bytes.

**The one property the contract called most important is preserved and asserted:** the
helper produces bytes the REAL verifier verifies, because it signs through
`signTagadaBody`, the function `verifyTagadaSignature` is written against
(`tagada-signature.test.ts`). Name and arity are the deviation; correctness is not.

### Lane B — database

| Action | Path |
| --- | --- |
| edit | `libs/db/prisma/schema.prisma` |
| edit | `libs/db/prisma/migrations/20260720000000_init/migration.sql` |
| edit | `libs/db/prisma/migrations/20260720000100_invariants_sequences_grants/migration.sql` |
| edit | `libs/db/src/client.ts` |

### Lane C — payments core (gateway, service, catalog mirror)

| Action | Path |
| --- | --- |
| **create** | `apps/api/src/modules/payments/tagada/tagada.gateway.ts` |
| **create** | `apps/api/src/modules/payments/tagada/live-tagada.gateway.ts` |
| **create** | `apps/api/src/modules/payments/tagada/tagada-refund.schema.ts` (+ `.test.ts`) |
| **create** | `apps/api/src/modules/payments/tagada/register-webhook.script.ts` |
| **create** | `apps/api/src/modules/payments/testing/fake-tagada.gateway.ts` |
| **create** | `apps/api/src/modules/payments/testing/tagada-objects.ts` |
| delete | `apps/api/src/modules/payments/stripe/` (whole directory, incl. `stripe-api-version.ts` + test) |
| delete | `apps/api/src/modules/payments/testing/stripe-objects.ts` |
| edit | `apps/api/src/modules/payments/payments.service.ts` (+ `.test.ts`) |
| edit | `apps/api/src/modules/payments/product-sync.service.ts` (+ `.test.ts`) |
| edit | `apps/api/src/modules/payments/payments.controller.ts` |
| edit | `apps/api/src/modules/payments/payments.module.ts` |
| edit | `apps/api/src/modules/payments/payments.errors.ts` |
| edit | `apps/api/src/modules/payments/order-state.port.ts` (+ `.test.ts`) |
| edit | `apps/api/src/modules/payments/testing/payments.fakes.ts` |
| edit | `apps/api/src/modules/payments/repository/payments.repository.ts` |
| edit | `apps/api/src/modules/payments/repository/prisma-payments.repository.ts` |
| edit | `apps/api/src/modules/payments/dto/payments.dto.ts` |
| rename | `stripe-sync.outbox-handler.ts` → `catalog-sync.outbox-handler.ts` (+ test) |

Lane C **owns** the repository port. Its final signatures are frozen here so Lane D can
code against them without waiting:

```ts
// Renamed fields on existing shapes
OrderSnapshot.providerCheckoutToken: string | null;
OrderSnapshot.providerOrderId: string | null;
PaymentSnapshot.providerPaymentId: string | null;
PaymentSnapshot.providerTransactionId: string | null;
CatalogProductSnapshot.providerProductId: string | null;
CatalogVariantSnapshot.providerVariantId: string | null;
RecordPaymentAttemptInput.providerPaymentId: string | null;
UpdatePaymentInput.providerPaymentId: string;           // was stripePaymentIntentId
UpdatePaymentInput.providerTransactionId: string | null; // was stripeChargeId
RecordRefundInput.providerRefundId: string | null;
RecordDisputeInput.providerDisputeId: string;

// Renamed methods
findOrderByProviderReference(ref: ProviderOrderReference): Promise<OrderSnapshot | null>;
findPaymentByProviderId(providerPaymentId: string): Promise<PaymentSnapshot | null>;
updatePaymentByProviderId(input: UpdatePaymentInput): Promise<void>;
linkCheckoutToken(orderId: string, checkoutToken: string): Promise<void>;
linkProviderProduct(productId: string, providerProductId: string): Promise<void>;
linkProviderVariant(variantId: string, providerVariantId: string): Promise<void>;

// New
linkProviderOrder(orderId: string, providerOrderId: string): Promise<void>;

// Changed
runOnceForEvent(
  event: { readonly id: string; readonly type: string; readonly derived: boolean },
  apply: (tx: PaymentsWriter) => Promise<void>,
): Promise<boolean>;
```

`payments.module.ts`, Lane C applies verbatim: bind `{ provide: TAGADA_GATEWAY, useClass:
LiveTagadaGateway }`; register `TagadaWebhookController` in `controllers` and
`TagadaWebhookService` in `providers` (both Lane D files); export `PaymentsService`,
`ProductSyncService`, `TagadaWebhookService`, `TAGADA_GATEWAY`.

`payments.controller.ts` route rename: `POST /admin/payments/products/:productId/stripe-sync`
→ `POST /admin/payments/products/:productId/resync`. Lane F must use the same string.

New errors in `payments.errors.ts`: `CheckoutTokenMissingError`,
`VariantNotMirroredError`, `DiscountsUnsupportedError`, `TagadaBootCheckFailedError`.

### Lane D — webhook plane

| Action | Path |
| --- | --- |
| **create** | `apps/api/src/modules/payments/webhook/tagada-signature.ts` (+ `.test.ts`) |
| **create** | `apps/api/src/modules/payments/webhook/tagada-webhook.schemas.ts` (+ `.test.ts`) |
| **create** | `apps/api/src/modules/payments/webhook/provider-event-id.ts` (+ `.test.ts`) |
| **create** | `apps/api/src/modules/payments/webhook/tagada-webhook.controller.ts` (+ `.test.ts`) |
| **create** | `apps/api/src/modules/payments/webhook/tagada-webhook.service.ts` (+ `.test.ts`) |
| **create** | `apps/api/src/modules/payments/webhook/tagada-webhook.reservations.test.ts` |
| delete | `apps/api/src/modules/payments/stripe-webhook.controller.ts` (+ test) |
| delete | `apps/api/src/modules/payments/stripe-webhook.service.ts` (+ test, + `stripe-webhook.reservations.test.ts`) |
| **create** | `apps/api-e2e/src/tagada-webhook-dedupe.spec.ts` |
| edit | `apps/api-e2e/src/README.md` |

`tagada-webhook.service.ts` preserves the deleted service's structure — dedupe-inside-
transaction, idempotent transitions, reservation commit, everything-expensive-is-enqueued —
and replaces the discriminated-union `switch` with a `switch` on the parsed `type` string.
Handler map:

| Event type | Handler |
| --- | --- |
| `payment/succeeded`, `order/paid` | `applySettlement` — §6 amount check, then `applyPaid` or `applyMismatch` |
| `payment/failed`, `payment/rejected`, `order/failed` | `applyFailed` |
| `payment/refunded`, `order/refunded` | `reconcileRefund` — converge by **difference** against `order.refundedTotal`, exactly as the deleted `charge.refunded` handler did |
| anything else | `{ status: "ignored" }`, 200 |

`WebhookOutcome` gains three members:

```ts
export type WebhookOutcome =
  | { readonly status: "applied"; readonly type: string }
  | { readonly status: "duplicate"; readonly type: string }
  | { readonly status: "ignored"; readonly type: string; readonly reason: string }
  | { readonly status: "unmatched"; readonly type: string }
  | { readonly status: "unparsable" }
  | { readonly status: "stale"; readonly type: string };
```

Dropped with no replacement — no CRM analogue exists: SCA / `requires_action`, dispute
handlers, and inbound catalog-drift detection (`product.updated` / `price.updated`).
Disputes remain representable in the schema; there is simply no event type to receive.

### Lane E — cross-module renames (orders, catalog, outbox, composition root, worker)

| Action | Path |
| --- | --- |
| edit | `apps/api/src/modules/orders/orders.service.ts`, `orders.mapper.ts`, `dto/orders.dto.ts`, `orders.controller.ts`, `orders.module.ts` (+ tests) |
| edit | `apps/api/src/modules/orders/order-status.machine.ts` (+ test) — add `PAYMENT_MISMATCH`; retarget the `PAID` reason string |
| edit | `apps/api/src/modules/catalog/product.mapper.ts` (+ test), `catalog.events.ts`, `catalog.module.ts`, `products.service.ts`, `product-inventory.service.ts` |
| edit | `apps/api/src/modules/outbox/outbox.module.ts` (+ `outbox.module.di.test.ts`) |
| edit | `apps/api/src/app.module.ts` (+ `app.module.test.ts`), `apps/api/src/main.ts` |
| edit | `apps/api/src/modules/auth/auth.module.test.ts`, `modules/queue/queue.module.di.test.ts` (env fixtures) |
| edit | `apps/api/src/modules/checkout/*.ts` (+ test) — **comments and string fixtures only**; no coupling to Tagada |
| edit | `apps/api/src/modules/email/*`, `shipping/shipping-tax.resolver.ts`, `admin-metrics.service.ts`, `admin-products.service.ts`, `cart-totals.ts`, `cart.controller.ts`, `discount-calculator.ts` (comments) |
| edit | `apps/api/src/common/decorators/public.decorator.ts`, `apps/api/tsconfig.app.json` (comments) |
| rename | `apps/api/src/modules/stripe-sync/` → `modules/provider-sync/provider-sync.module.ts` |
| rename | `apps/api/src/modules/stripe-webhook/` → `modules/tagada-webhook/tagada-webhook.module.ts` |
| edit | `apps/worker/src/worker.module.ts` (consumer name → `provider-sync`), `apps/worker/Dockerfile` (comment) |

`product.mapper.test.ts` L140-151 — *"never serialises Stripe ids or S3 object keys"* — is
a **security gate**. Retarget it to `providerProductId` / `providerVariantId`. Never delete
it.

### Lane F — dashboard

| Action | Path |
| --- | --- |
| rename | `src/lib/admin/stripe-sync.ts` → `src/lib/admin/provider-sync.ts` (symbols → `syncStateSchema`, `SyncState`, `SYNC_TONE`, `SYNC_LABEL`) |
| rename | `src/components/admin/stripe-sync-badge.tsx` → `provider-sync-badge.tsx` (`ProviderSyncBadge`) |
| edit | `src/app/[locale]/(admin)/admin/products/page.tsx` — column header `Stripe` → `Sync` |
| edit | `src/app/[locale]/(admin)/admin/products/[id]/page.tsx` |
| edit | `src/lib/admin/api.ts` — path → `/admin/products/resync` |
| edit | `src/lib/admin/order-status.ts` (+ `order-status.test.ts`) — add `PAYMENT_MISMATCH`; retarget the `PAID` reason string in **both files together** |
| edit | `src/lib/account/fixtures.ts` — `provider: "TAGADA"`, renamed fields |
| edit | `src/components/admin/refund-form.tsx` — user-visible copy |
| edit | `src/lib/admin/api.test.ts`, `src/components/admin/order-controls.test.tsx`, `src/components/account/order-detail.test.tsx`, `src/lib/env.ts`, `src/lib/admin/schemas.ts` |

`apps/storefront/**` has **zero Stripe references**, so no *rename* lane owns it.

**CORRECTION (2026-07-21) — it is not untouched, and the original claim hid a hole.** The
storefront must ship the page the return URL points at. `payments.service.ts` sends a paying
customer to `${STOREFRONT_URL}/checkout/processing?order=…`, and `apps/storefront/src/app/
[locale]/` had no `checkout/` segment at all — so the mandated processing-and-polling screen
(approved spec, checkout step 4) was a 404 that nobody owned, on the one page a customer
reaches with their card already charged. The server half was complete and unconsumed:
`GET payments/orders/:orderNumber/status` existed with nothing calling it.

Also corrected in the same pass: the return URL carried **no locale segment**, while every
storefront route is locale-scoped. The rule now lives once, in `libs/i18n`
(`STOREFRONT_LOCALES` / `DEFAULT_STOREFRONT_LOCALE` / `STOREFRONT_LOCALE_PREFIX` /
`localePathname` / `storefrontUrl`); `apps/storefront/src/i18n/routing.ts` feeds those exact
constants to `defineRouting`, and `payments.service.ts` composes the return URL from the
same function, so the two cannot disagree. An English order now returns to
`/en/checkout/processing`, a Spanish one to `/checkout/processing` (`as-needed` prefixing).

Storefront files this adds: `src/app/[locale]/checkout/processing/page.tsx`,
`src/components/checkout-processing.tsx`, `src/lib/api/order-status.ts`, a `checkout`
namespace in both message catalogues (`PAYMENT_MISMATCH` gets its own copy — money may have
moved, so "you were not charged" would be a lie), `NEXT_PUBLIC_API_URL` in
`.env.local.example`, and `apps/storefront-e2e/src/checkout-return.spec.ts`, which is the
only check that the URL the API mints resolves to a route this app serves — a mismatch there
is invisible to tsc, eslint and every unit test.

The dashboard must render `PAYMENT_MISMATCH` with a **distinct, alarming** tone (not
reused from `FAILED`) and copy naming the discrepancy explicitly. Both locales.

### Lane G — cleanup, runs LAST

| Action | Path |
| --- | --- |
| edit | `package.json` — remove `"stripe": "^18.5.0"` |
| edit | `pnpm-lock.yaml` — regenerate via `pnpm install` |
| edit | `CLAUDE.md` — rewrite the Payments section (§13 below) |
| edit | `README.md` |
| edit | `docs/superpowers/specs/2026-06-11-nexumlabs-design.md` — supersession note only ✅ done |

Per the approved spec's rollback plan, Stripe removal is a **dedicated commit, last, after
Tagada is green**, so reverting one commit restores the adapter.

---

## 12. Required tests, and the spike gates

### 12.1 Required tests — a lane is not done without these

**Lane D, `tagada-signature.test.ts`** — the security boundary:

1. A signature built by `buildSignedTagadaEvent` verifies.
2. A **forged** signature (right scheme, wrong secret) is rejected.
3. A body mutated by **one byte** after signing is rejected.
4. A body that has been through `JSON.parse` → `JSON.stringify` fails to verify. *(This is
   the defect the fake exists to catch.)*
5. An absent header is rejected.
6. A header without the `sha256=` prefix is rejected.
7. A header with non-hex or wrong-length content is rejected and **does not throw** —
   `timingSafeEqual` throws on a length mismatch; the guard must catch it.

**Lane D, `tagada-webhook.controller.test.ts`:**

8. Missing raw body → `400 RAW_BODY_UNAVAILABLE`, distinct from a signature failure.
9. Valid signature + duplicate event id → `200`, `{ status: "duplicate" }`, handler ran
   exactly once.
10. Verified body failing zod → `200 { status: "unparsable" }` + alert. **Never a 400.**
11. `occurredAt` outside ±300 s → `200 { status: "stale" }`, no state change.
12. An event carrying none of the three correlation keys → `200 { status: "unmatched" }`.

**Lane D, `tagada-webhook.service.test.ts` — the amount check is REQUIRED, not an edge case:**

13. Reported amount **differs** → order is `PAYMENT_MISMATCH`, **not** `PAID`.
14. Reported currency differs → `PAYMENT_MISMATCH`.
15. Amount **absent** → `PAYMENT_MISMATCH` with reason `AMOUNT_ABSENT`. Absence is not
    agreement.
16. On mismatch: reservations are **neither committed nor released**, and no
    confirmation / receipt / invoice / fulfilment job is enqueued.
17. A second `payment/succeeded` for an order already in `PAYMENT_MISMATCH` does **not**
    promote it to `PAID`.
18. Exact amount match → `PAID`, reservations committed, all four job families enqueued.
19. Correlation resolves by `checkoutToken`; by `cartToken` when `checkoutToken` is absent;
    by `providerOrderId` when both are absent.
20. `providerOrderId` is backfilled on first correlation and **not** overwritten on the
    second event.

**Lane D, `provider-event-id.test.ts`:**

21. A vendor `id` is used verbatim, `derived: false`.
22. An absent `id` yields a `derived:`-prefixed key, `derived: true`, ≤ 64 chars.
23. The composite is **deterministic** for identical inputs.
24. The composite **differs** when any one of the four inputs differs.

**Lane C:** null `checkoutToken` → `CheckoutTokenMissingError` and **no order row is
mutated**. An unmirrored variant → `VariantNotMirroredError`. `discountTotal > 0` →
`DiscountsUnsupportedError`. Idempotency-key determinism preserved. Gateway-called-before-
commit ordering preserved. `tagadaRefundResultSchema` extracts an id from each of the three
shapes and yields `null` from none of them.

**Lane D, `apps/api-e2e/src/tagada-webhook-dedupe.spec.ts`** — real Postgres via
testcontainers, per the approved spec: two **concurrent** POSTs of the identical signed
event; assert exactly one `provider_event` row, exactly one `PAID` transition, exactly one
stock decrement. This is the only test that proves the transaction boundary, and
`apps/api-e2e` currently has zero specs.

**AMENDED — the identical-event case is necessary but NOT sufficient.** It only exercises
what `provider_event` covers. Two more concurrent cases are required, because both were
real, measured defects (§7.2):

1. **`payment/succeeded` and `order/paid` fired together with DIFFERENT ids and no
   `paymentId`.** Two dedupe rows is the CORRECT outcome — they are distinct events — so
   this proves the `FOR UPDATE` order lock, not the dedupe table. Assert one
   `payment.succeeded` order event, **exactly one `invoice-pdf` job** (a second is a second
   gap-free invoice number for one order), exactly one `order-fulfilment` job (a second is a
   shipment sent twice), three emails, one SALE ledger row. Omitting `paymentId` is
   deliberate: the unique index on `payment.providerPaymentId` would otherwise mask the
   race behind the 500 that is case 2.
2. **The same race WITH a shared `paymentId`.** Assert **200 on both** — a 5xx on an
   authentic delivery is the retry storm §4.1 forbids — plus exactly one `payment` row
   carrying the reported amount, and one `payment.succeeded` event.

Both are in the shipped spec and both pass against real Postgres.

### 12.2 Spike gates — what a live sandbox must settle

These do **not** block implementation. Each has a stated failure direction that is loud and
safe. Record each answer back into this document.

| # | Question | Failure direction if we guessed wrong |
| --- | --- | --- |
| **S1** | Does a real CRM delivery carry `id`, `checkoutToken`, `cartToken`, `orderId`, a timestamp? | All are `.optional()`; a capture can only **narrow** §5.2. Absent correlation → `unmatched` + `warn`. Absent `id` → the documented composite. |
| **S2** | Minor or major units on the CRM plane (E9)? | Major units fail `.int()` or the equality — **every** order lands in `PAYMENT_MISMATCH` on the first live transaction. Loud, immediate, no money misapplied. |
| **S3** | Real `payments.refund` response shape (declared `unknown`)? | `providerRefundId` is stored `null`; the refund is still recorded and the money still moved. |
| **S4** | How to change the price of an already-mirrored variant, given no variant/price mutation exists in `Products`? | **Must be answered before `product-sync.service.ts` is considered complete.** Until then `syncProduct` must `throw` on a price delta for a mirrored variant rather than silently no-op — the mirror is load-bearing and a stale price is a mispriced charge. |
| **S5** | Could our events arrive on the **Processing** plane instead — which ships a typed `ProcessingWebhookEvent` with `id: string` **and** a timestamped, replay-guarded signature? | Would resolve §4.3 and §7 from types alone. Requires TagadaPay Processing onboarding (KYB, `tp_sk_…`). Worth one question to support. |

#### 12.2.1 Status ledger — as of 2026-07-21

"Record each answer back into this document" was an instruction with nowhere to record it.
This is that place. **Four of five gates are open**, and an open gate is not a defect: each
one's failure direction is stated above, implemented, and covered by a test. What is not
acceptable is an open gate nobody can see, so the status is written down rather than
inferred from the absence of an answer.

| # | Status | Where the guess lives in code | What closes it |
| --- | --- | --- | --- |
| **S1** | **OPEN** | `tagadaWebhookEnvelopeSchema` — `id`, `occurredAt`, `createdAt`, and all three correlation keys are `.optional()`; `correlationSchema.refine` requires at least one. `providerEventKey` falls back to a derived composite. | One captured sandbox delivery. It can only **narrow** the schema. Until then the replay window is unenforceable on a timestamp-less body, which `TagadaWebhookController.warnIfReplayWindowUnenforceable` logs once per process precisely so the answer arrives from production traffic rather than from an assumption. |
| **S2** | **OPEN** | `reportedAmountSchema` — `.int()` IS the unit assertion (§0 E9). | One real settlement. A major-unit guess sends every order to `PAYMENT_MISMATCH` on transaction one: loud, immediate, no money misapplied. **Do not "fix" it with a scale factor** — that is a knob that can silently disable the only check between us and a mispriced charge. |
| **S3** | **OPEN** | `tagadaRefundResultSchema` tolerates `id` \| `refund.id` \| `refunds[0].id` \| `null`; `RefundResponse.refundId` is `string \| null`. | One real refund. Worst case `providerRefundId` is stored `null` — the refund is still recorded and the money still moved. |
| **S4** | **CLOSED IN CODE** | `product-sync.service.ts` throws `VariantRepriceUnsupportedError` on a price delta for a mirrored variant rather than silently no-opping. | Nothing further blocks implementation. Repricing a mirrored variant still has no typed SDK path (`Products` is list/create/update/retrieve, `ProductUpdateParams` has no `variants`), so the throw stands until TagadaPay ships one. A stale mirror price is a mispriced charge; a loud refusal is not. |
| **S5** | **OPEN** | Nothing — we are on the CRM plane, and §4.3 and §7 are written for it. | One question to TagadaPay support. If the answer is yes, the Processing plane's typed envelope (`id: string`) and timestamped signature retire the §4.3 deviation and the §7 derived-id fallback together. That is the single highest-leverage open question in this integration. |

---

## 13. `CLAUDE.md` — replacement Payments section (Lane G)

The repo's own instructions currently mandate Stripe. Lane G replaces that section with:

> ## Payments — this SUPERSEDES the old rules
>
> The former standing rules *"checkout is a redirect, never a form"* and *"never build
> payment/checkout UI in Next.js"* are **deliberately obsolete**. Checkout redirects to
> **TagadaPay hosted checkout**. There is no Stripe code in this repository; Tagada is a
> PSP orchestrator and may route card traffic over Stripe rails internally.
>
> - **Our API is the source of truth; Tagada is a downstream replica.** Sync is one-way,
>   through a transactional outbox — never an inline Tagada call in a request handler.
> - **The catalog mirror is load-bearing, not an optimisation.** Tagada checkout items are
>   `{ variantId, quantity }` and an amount cannot be passed in, so a variant that has not
>   synced cannot be purchased. Sync failure is an outage.
> - **An order becomes PAID only via a signature-verified webhook whose reported amount
>   matches our own.** The browser return URL renders a "processing" state and polls. A
>   client-side success redirect is forged in ten seconds.
> - **The webhook's reported amount is untrusted input.** A mismatch — or an absent amount —
>   moves the order to `PAYMENT_MISMATCH` and alerts. It never becomes `PAID`. Our ledger
>   stays authoritative and a silent mispricing becomes a loud failure.
> - **Webhook verification is ours, not the SDK's.** `tagada.webhooks.constructEvent` is an
>   unvalidated `JSON.parse` into a caller-named generic, and the SDK's honest verifier is
>   not exported. See `payments/webhook/tagada-signature.ts`.
> - Full contract: `docs/superpowers/specs/2026-07-21-tagadapay-integration-contract.md`.
