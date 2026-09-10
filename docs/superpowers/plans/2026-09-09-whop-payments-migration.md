# Whop payments migration — implementation plan

**Status:** EXECUTED, 2026-09-09. Historical — the binding output is
`docs/superpowers/specs/2026-09-09-whop-integration-contract.md`, which supersedes this
plan wherever the two differ (notably §7: `Whop.Payment` has no `refunds` array, so
`RefundResponse.refundId` stays `string | null` and `libs/contracts` is unchanged).
**Replaced:** `docs/superpowers/specs/2026-07-21-tagadapay-integration-contract.md`, now
marked SUPERSEDED.

**Deliverable of Phase 0 is a new binding contract**,
`docs/superpowers/specs/2026-09-09-whop-integration-contract.md`, written to the same
standard: every signature, column, schema, env var and file path verbatim, every claim
cited to a shipped file, every genuine unknown recorded as a spike gate with a stated
failure direction. CLAUDE.md's "one file in that tree is BINDING" note is repointed at it
in the same commit.

---

## 0. Evidence ledger

Verified against **`@whop/sdk@1.1.2`** (installed and read in a scratch dir) and
`docs.whop.com`. Nothing below is inferred from prose alone where a type exists.

| # | Fact | Evidence |
| --- | --- | --- |
| W1 | `checkoutConfigurations.create` accepts an **inline `plan`** carrying `initial_price`, `currency`, `plan_type: "one_time"`, `title`, `metadata`, `visibility`, `product_id`, `force_create_new_plan`. **An amount CAN be passed in.** | `api/resources/checkoutConfigurations/client/requests/CreateCheckoutConfigurationsRequest.d.ts` (`Plan` namespace) |
| W2 | The same call takes top-level `metadata` and `redirect_url`, and returns `{ id, purchase_url?: string \| null, ... }`. Docs: "Payments and memberships created from a checkout session inherit its metadata." | same file; `resources/checkoutConfigurations/types/CreateCheckoutConfigurationsResponse.d.ts`; `api-reference/checkout-configurations/checkout-configuration` |
| W3 | Request fields are all optional but there is **no index signature**, so a typo is a compile error — unlike Tagada's `CheckoutInitParams`. | `CreateCheckoutConfigurationsRequest.d.ts` |
| W4 | Webhooks are **Standard Webhooks**: headers `webhook-id`, `webhook-timestamp`, `webhook-signature: v1,<base64>`; signed material is `{webhook-id}.{webhook-timestamp}.{raw body}`; 5-minute tolerance. | `docs.whop.com/developer/guides/webhooks`; `standardwebhooks@^1.0.0` is a hard dep of the SDK |
| W5 | **`unwrapWebhook` IS publicly exported** from `@whop/sdk/helpers`, does real verification via `standardwebhooks`, and base64-encodes the `ws_` secret to cancel that library's strict base64 decode. Getting that wrong throws `Base64Coder: incorrect characters for decoding`, not a verification failure. | `package.json` `exports["./helpers"]`; `dist/cjs/helpers/verifyWebhook.js` |
| W6 | `unwrapWebhook<TEvent = Record<string, unknown>>` — `TEvent` is an **unchecked assertion**, stated in its own doc comment: "nothing here checks the payload against it". | `dist/cjs/helpers/verifyWebhook.d.ts` |
| W7 | REST money is `Whop.Money = { amount: string /* exact decimal, MAJOR units */, currency, decimals, display_decimals }`. **A string so no float rounds it in transit.** | `api/types/Money.d.ts` |
| W8 | Webhook money is **not** `Money`. `PostPaymentSucceededPayload.data` is `Whop.PaymentLegacy`, whose `total`, `subtotal`, `refunded_amount`, `tax_amount` are bare `number` — major-unit floats. | `resources/payments/types/PostPaymentSucceededPayload.d.ts`; `api/types/PaymentLegacy.d.ts` |
| W9 | Request money is bare `number` in major units (`initial_price`, `partial_amount`). | `CreatePlansRequest.d.ts`; `RefundPaymentsRequest.d.ts` |
| W10 | `payments.refund({ id, partial_amount? })` returns a **typed `Promise<Payment>`** — not `unknown`. `Payment.refunded_amount: Money \| null`, and `Refund` is a first-class model with `id`, `status`, `amount`. | `resources/payments/client/Client.d.ts`; `api/types/Refund.d.ts` |
| W11 | `Idempotency-Key` is first-class: `idempotencyKey?: string` on `BaseRequestOptions`, per-request. 24-hour retention; same key + different body → 400; in-flight reuse → 409. | `dist/cjs/BaseClient.d.ts`; `docs.whop.com/developer/api/idempotency` |
| W12 | API version pinning is first-class: `apiVersionDate` on both client and request options. Payload shape is pinned by it. | `BaseClient.d.ts`; `docs.whop.com/developer/api/versioning` |
| W13 | EUR is supported (`Currency.Eur: "eur"`, lowercase). Payment lifecycle is `ReceiptStatus` (`draft \| open \| authorized \| paid \| pending \| uncollectible \| unresolved \| void`) plus a 29-value `FriendlyReceiptStatus` substatus. | `api/types/CheckoutConfiguration.d.ts`; `api/types/ReceiptStatus.d.ts`; `api/types/FriendlyReceiptStatus.d.ts` |
| W14 | The envelope carries a vendor-assigned `id` (`msg_…`) **and** the transport carries `webhook-id`. Docs: "Store `webhook-id` to identify and ignore duplicate deliveries." Retries: 12 attempts over ~71h. Ordering is **not** guaranteed. | `PostPaymentSucceededPayload.d.ts`; `docs.whop.com/developer/guides/webhooks` |
| W15 | Webhook endpoints are registered **in the Whop dashboard** (Developer → Webhooks), not through a bootstrap script. | `docs.whop.com/developer/quickstart` |
| W16 | `Plan.collect_tax: boolean` and `Plan.tax_type: inclusive \| exclusive \| unspecified` exist on the **response**, but neither is settable on create — only `override_tax_type`. | `api/types/Plan.d.ts` vs `CreatePlansRequest.d.ts` |

---

## 1. The three differences that reshape the design

Everything else in this plan follows from these. Each one **removes** load-bearing
machinery the Tagada contract needed.

### 1.1 Whop accepts our amount — so the catalog mirror dies

The Tagada contract's central constraint (E3) was that checkout items are
`{ variantId, quantity }` and *"an amount cannot be passed in"*. That is what made the
mirror *"load-bearing, not an optimisation"*, made sync failure an outage, and forced
`VariantNotMirroredError` and `DiscountsUnsupportedError`.

**That premise is false for Whop** (W1). One `checkoutConfigurations.create` carries
`plan.initial_price = order.grandTotal` — the number our API already computes from lines,
shipping, tax and discounts. The mirror buys nothing that pricing needs.

Consequences, all deletions:

- `product-sync.service.ts` and `catalog-sync.outbox-handler.ts` — **delete**.
- `Product.providerProductId`, `ProductVariant.providerVariantId`,
  `PriceHistory.providerVariantId` — **drop**.
- `VariantNotMirroredError` — **delete**. Nothing to mirror, nothing to fail on.
- `DiscountsUnsupportedError` — **delete**. A discounted order is now just a smaller
  `initial_price`. **This ships a feature the Tagada path could not have.**
- `catalog.events` → payments outbox coupling — **delete**.

This also makes CLAUDE.md's *"the catalog mirror is load-bearing"* clause obsolete; it is
rewritten in the same commit.

> **Naming.** One Whop product (`WHOP_PRODUCT_ID`, e.g. "Nexum Labs Order") owns every
> per-order plan. The customer-facing line item on Whop's page is the plan `title`, which
> we set to the order number. Plans are reused across orders with an identical total
> (`force_create_new_plan` left unset); per-order identity rides on the **checkout
> configuration's** metadata, not the plan's, so reuse is safe.

### 1.2 Whop's verifier is public and correct — so our hand-rolled crypto dies

The Tagada contract had to implement HMAC in-repo for two stated reasons: the SDK's honest
verifier was unexported (E5) and the exported one was an unvalidated `JSON.parse` (E6).

**Reason one is gone** (W5). `unwrapWebhook` is exported, does Standard Webhooks
verification, and handles a `ws_`-secret base64 quirk that we would very likely get wrong
by hand — the failure mode is a constructor throw, not a clean `false`.

**Reason two survives** (W6): `TEvent` is still an unchecked assertion. So the split is:

- **Verification: theirs.** Call `unwrapWebhook(rawBody, { headers, key })` and **never
  name a type parameter** — let it default to `Record<string, unknown>`.
- **Parsing: ours.** zod over that record, exactly as today.

Deletions:

- `webhook/tagada-signature.ts` + tests — **delete**. Replaced by a thin
  `whop-webhook.verify.ts` that adapts `WebhookVerificationError` into our error envelope.
- `flattenTagadaEnvelope` — **delete**. Tagada had three possible envelope layouts and no
  declared type; Whop's envelope is one documented shape (`{ id, type, api_version,
  api_version_date, timestamp, account_id, data, previous_attributes? }`) with generated
  types per event.
- The `derived:` fallback in `provider-event-id.ts` and the whole `ProviderEvent.derived`
  column — **delete**. Whop assigns `webhook-id` and an envelope `id` (W14); the
  content-fingerprint fallback existed only because Tagada might supply neither.
- **The §4.3 replay hole closes outright.** Whop binds `webhook-timestamp` into the signed
  material with a 5-minute tolerance (W4) — the property the Tagada contract explicitly
  could not obtain and documented as a residual hole.
- `libs/testing/src/tagada-webhook.ts` → rewritten as `whop-webhook.ts` signing the
  Standard Webhooks material.

### 1.3 Whop money is major-unit decimal — so `libs/money` grows exactly one boundary

Rule 3 (integer minor units end-to-end) is unchanged **inside** the system. Whop is
outside it, and speaks three dialects (W7/W8/W9). One converter pair in `libs/money`,
nowhere else:

```ts
/** Minor → the major-unit decimal STRING Whop's REST bodies carry. Already exists. */
toDecimalString(amount: Minor, currency: CurrencyCode): string

/** The inverse. Integer/string arithmetic only — no float ever touches a price. */
fromDecimalString(value: string, currency: CurrencyCode): Minor
```

Call sites:

- **Outbound** (`initial_price`, `partial_amount` — bare `number`, W9):
  `Number(toDecimalString(minor, "EUR"))`. Safe because the double nearest `49.99`
  serialises back to exactly `49.99` (JS emits the shortest round-tripping form). Guarded
  by a test that round-trips every amount from 1 to 10 000 000 minor units.
- **Inbound REST** (`Money.amount`, W7): `fromDecimalString(money.amount, currency)` —
  exact, it is already a string.
- **Inbound webhook** (`PaymentLegacy.total`, a float, W8): `fromDecimalString(String(n),
  currency)`. `String(n)` is the shortest round-tripping decimal, so this is exact for
  every value Whop can actually send; `fromDecimalString` throws on anything carrying more
  fraction digits than the currency's exponent rather than silently rounding.

`fromDecimalString` rejects — never coerces — exponent notation, more precision than the
currency allows, and non-finite input. A malformed amount must reach `PAYMENT_MISMATCH`,
not a rounded number.

---

## 2. What stays exactly as it is

Load-bearing and untouched. Listed so the migration does not drift into a rewrite.

- **`checkout.service.ts` and `CheckoutPaymentsPort = Pick<PaymentsService,
  "startCheckout">`.** Still not coupled to a PSP.
- **The order state machine**, `order-settlement.ts`, `isRedundantTransition`, and every
  `OrderStatus` value — including `PAYMENT_MISMATCH` and its `PARTIALLY_REFUNDED` edge.
- **The rule that an order becomes `PAID` only on a signature-verified webhook whose
  reported amount matches ours.** Unchanged, and now enforced on an exactly-parsed amount.
- **The processing-and-poll return flow.** `/checkout/processing`,
  `GET payments/orders/:orderNumber/status`, `CheckoutProcessing`. Whop's `redirect_url`
  points at the same page. **No storefront behaviour change** — only three comments and
  one test fixture URL mention Tagada by name.
- **`ProviderEvent` dedupe inside the state-change transaction**, and `FOR UPDATE` on the
  correlated order.
- **Path-scoped raw-body middleware.** The §4.0 deviation was right and stays; only the
  route constant is renamed (`WHOP_WEBHOOK_ROUTE`). Standard Webhooks signs raw bytes, so
  the requirement is identical.
- **`PAYMENTS_ENABLED=false` demo mode**, which settles in-process. Provider-agnostic.
- **`idempotency`, `outbox`, `revalidation`, `orders`, `email`** — untouched.

---

## 3. Order correlation — simpler than Tagada's three-key guess

Tagada needed a three-rank fallback chain plus a backfill rule because no type proved any
key round-trips. Whop documents metadata inheritance (W2) and types it.

| Rank | Key | Column | Why |
| --- | --- | --- | --- |
| 1 | `data.metadata.order_id` | `Order.id` | Our own UUID, set on the checkout configuration, inherited by the payment. Documented, and independent of anything Whop mints. |
| 2 | `data.checkout_configuration_id` | `Order.providerCheckoutId` | Persisted before the customer reaches the payment page, so it cannot lose a race with the webhook. |

Rank 3 and the `linkProviderOrder` backfill rule are **deleted** — they existed to survive
a payload that carried none of our keys. `Order.providerOrderId` is dropped;
`providerCheckoutToken` is renamed `providerCheckoutId` (it holds a `ch_…`).

Unmatched events keep today's behaviour: log at `warn`, `200`, `{ status: "unmatched" }`.
A non-2xx would cost us a 71-hour retry storm (W14) and eventual endpoint disablement.

**Ordering is not guaranteed** (W14) — already handled by `isRedundantTransition` and the
order-row optimistic concurrency column. Worth an explicit test rather than an assumption.

---

## 4. Config changes

| Removed | Added |
| --- | --- |
| `TAGADA_API_KEY` | `WHOP_API_KEY` — `z.string().min(20)` |
| `TAGADA_WEBHOOK_SECRET` | `WHOP_WEBHOOK_SECRET` — `secret()`, must start `ws_` (W5: the prefix is part of the signing key, never strip it) |
| `TAGADA_STORE_ID` | `WHOP_ACCOUNT_ID` — `biz_` prefixed |
| `TAGADA_CHECKOUT_URL` | *(gone — `purchase_url` comes back on the response)* |
| `TAGADA_BASE_URL` | `WHOP_BASE_URL` — default `https://api.whop.com/api/v1` |
| `TAGADA_BOOT_CHECK` | `WHOP_BOOT_CHECK` — same production refinement |
| — | `WHOP_PRODUCT_ID` — `prod_` prefixed, the single product per-order plans hang off |
| — | `WHOP_API_VERSION_DATE` — **pinned** (W12). Unpinned, Whop can change `PaymentLegacy` under us. |

The `sk_crm_test_` / legacy-UUID production refinements are replaced by the `ws_` and
`biz_`/`prod_` prefix checks. `PAYMENTS_ENABLED`'s production refinement is unchanged.

`.env.example` and `libs/config/src/env-example.test.ts` (which asserts the two agree)
move together.

---

## 5. Database migration

One migration, `whop_payments`:

```
PaymentProvider          enum: TAGADA -> WHOP
Order.providerCheckoutToken  -> renamed providerCheckoutId
Order.providerOrderId        -> DROP
Product.providerProductId    -> DROP
ProductVariant.providerVariantId -> DROP
PriceHistory.providerVariantId   -> DROP
ProviderEvent.derived        -> DROP
```

`libs/contracts/src/lib/enums.ts`: `paymentProviderSchema = z.enum(["WHOP"])`.

> **Existing rows.** This branch has no production payment data (demo mode, per
> `PAYMENTS_ENABLED=false`). The migration therefore rewrites the enum in place rather
> than carrying both values. **Confirm before running against `nexumlabs-prod`** — if any
> `payment` row exists, this becomes an additive `WHOP` value plus a backfill instead, and
> the plan is amended.

---

## 6. Work plan

TDD throughout, per rule 5: failing test → minimal implementation → pass → commit. Each
phase is independently green (`pnpm affected`).

### Phase 0 — the contract
Write `docs/superpowers/specs/2026-09-09-whop-integration-contract.md` from §0–§5 above,
at the Tagada contract's level of detail. Repoint CLAUDE.md's binding-file note and rewrite
its "Payments" section (the mirror clause and the discount limitation both invert).
Mark the Tagada contract `SUPERSEDED` in its header — do not delete it; it is the record of
why several of these decisions were made.

**Nothing else starts until this is reviewed.** Getting the money boundary or the
correlation keys wrong here is a mispricing bug, and the whole reason this repo keeps a
design lock is to settle those before code exists.

### Phase 1 — `libs/money`
`fromDecimalString` + tests: round-trip property over the full minor range, EUR/JPY/KWD
exponents, and explicit rejection cases (exponent notation, over-precision, `NaN`,
`Infinity`, empty, `"1,50"`). No dependency on anything Whop.

### Phase 2 — the gateway port
- `payments/whop/whop.gateway.ts` — `WhopGateway` interface + `WHOP_GATEWAY` symbol.
  Methods, and **only** these: `createCheckoutConfiguration`, `retrievePayment`,
  `refundPayment`. No product/plan/webhook-registration methods — §1.1 deletes the mirror
  and W15 says registration is a dashboard action.
- Keep the narrow-params discipline (`WhopCheckoutParams` with required fields) for
  auditability, but **drop the `_ParamsAreAssignable` proof**: it existed to defend against
  Tagada's index signature (E2), and W3 says Whop has none, so tsc already catches typos.
- `payments/whop/live-whop.gateway.ts` — one `new Whop({ apiKey, baseUrl, apiVersionDate })`,
  `OnModuleInit` boot check via `accounts.me()`, SDK errors narrowed and rethrown as
  `payments.errors.ts` types, `idempotencyKey` threaded through `RequestOptions` (W11).
- `payments/testing/fake-whop.gateway.ts` — `implements WhopGateway`, zero casts, with a
  settable `nextPurchaseUrl: string | null` so the null-`purchase_url` path is testable
  (W2 types it nullable).

### Phase 3 — checkout
Rewrite `PaymentsService.startCheckout`:

1. Load order + lines; `OrderNotFoundError` / `OrderNotPayableError` unchanged.
2. Local-total invariant unchanged (`chargedTotal !== grandTotal → CheckoutTotalMismatchError`).
   Its meaning **reverts to the strong one**: it now again predicts what the gateway will
   charge, because we set the price.
3. One `createCheckoutConfiguration` call with `plan.initial_price =
   Number(toDecimalString(order.grandTotal, "EUR"))`, `metadata: { order_id, order_number }`,
   `redirect_url = storefrontUrl(CHECKOUT_PROCESSING_PATH, locale)`,
   `idempotencyKey: idempotencyKey("checkout", order.id, order.grandTotal)` (derivation unchanged).
4. `purchase_url === null` → `CheckoutUrlMissingError` (replaces `CheckoutTokenMissingError`,
   same rationale: never strand an order with no correlation handle).
5. Transaction unchanged: `linkCheckoutId`, `recordPaymentAttempt`, `AWAITING_PAYMENT`,
   `appendOrderEvent`.

Delete the sync gate, the discount guard, and their errors.

### Phase 4 — webhook
- `webhook/whop-webhook.verify.ts` — wraps `unwrapWebhook`, catches
  `WebhookVerificationError`, returns a discriminated result. Never names `TEvent` (W6).
- `webhook/whop-webhook.schemas.ts` — zod over the envelope and over `PaymentLegacy`'s
  settlement-relevant subset. `.strict()` is **not** used on the payload: Whop adds fields
  under a pinned version and an unknown field must not 400 a real settlement.
- `webhook/whop-webhook.controller.ts` — sequence collapses from 9 steps to 6:
  raw body → `unwrapWebhook` (signature **and** timestamp, W4) → zod → dedupe on
  `webhook-id` → act. Steps 3, 4 and 7 of the Tagada sequence are now the vendor's.
- `webhook/whop-webhook.service.ts` — handlers for `payment.succeeded`, `payment.failed`,
  `refund.created`, `refund.updated`, `dispute.created`. Amount comparison uses
  `fromDecimalString(String(data.total), currency)`; mismatch or absent → `PAYMENT_MISMATCH`
  + alert, never `PAID`. Unchanged rule, exact arithmetic.
- `libs/testing/src/whop-webhook.ts` — Standard Webhooks signer for tests, replacing the
  Tagada one.

### Phase 5 — refunds
`refundOrder`: orchestration, ceiling recomputation, transaction re-read and ledger writes
all unchanged. The call becomes:

```ts
const payment = await this.whop.refundPayment(
  { id: payment.providerPaymentId, partial_amount: Number(toDecimalString(requested, "EUR")) },
  { idempotencyKey: this.idempotencyKey("refund", order.id, order.refundedTotal, requested) },
);
```

`tagada-refund.schema.ts` — **delete**. W10 gives a typed `Payment` back, so the tolerant
"id might be in one of three places, or absent" schema has nothing to defend against.
`RefundResponse.refundId` goes back to `string` (non-null) in `libs/contracts`.

> **Refund reasons.** Whop's `Refund.reason` is a closed vendor enum, and
> `RefundPaymentsRequest` has no `metadata`. Our richer `RefundReason` vocabulary
> therefore **cannot** ride along, unlike the Tagada path. It stays authoritative in our
> own `Refund` row; Whop simply does not learn it. Stated, not worked around.

### Phase 6 — sweep
Delete `product-sync`, `catalog-sync.outbox-handler`, `register-webhook.script` and the
`tagada:register-webhook` package script; migration; contracts enum; the three storefront
comments and one fixture URL; `apps/dashboard/src/lib/account/fixtures.ts` provider value;
rename `apps/api-e2e/src/tagada-webhook-dedupe.spec.ts`. Then `pnpm typecheck && pnpm lint
&& pnpm test && pnpm e2e`, and `grep -ri tagada` must return only the superseded spec.

**82 TypeScript files currently mention Tagada.** The large ones are the gateway (139
lines of mentions across impl + test), the webhook plane (~1 100 lines) and
`product-sync` (~84) — the last of which is deleted outright, not ported.

---

## 7. Spike gates

Unknowns that a sandbox account settles and types cannot. Each states its failure
direction, per the Tagada contract's convention. **None blocks Phases 0–2.**

- **S1 — tax behaviour. The one that can overcharge a customer.** We compute EU VAT
  ourselves and it is already inside `grandTotal`. `Plan.collect_tax` and `Plan.tax_type`
  exist on responses but are not settable on create (W16). If the account is configured to
  collect tax, Whop may add VAT **on top** of a total that already contains it.
  *Failure direction: loud.* Every affected order fails the amount check and lands in
  `PAYMENT_MISMATCH` rather than silently overcharging. Verify against a sandbox checkout
  before any production traffic; if tax is added, the fix is `override_tax_type:
  "inclusive"` or an account-level setting, and the contract is amended.
- **S2 — metadata round-trip.** Confirm `checkout_configuration.metadata` actually appears
  as `payment.metadata` on a real `payment.succeeded`. *Failure direction: safe* — rank 2
  (`checkout_configuration_id`) still correlates, and rank 1 becomes dead weight.
- **S3 — `purchase_url` nullability.** Typed `string | null` (W2). Observe whether it is
  ever null in practice. Handled either way by `CheckoutUrlMissingError`.
- **S4 — customer email prefill.** No email field on `CreateCheckoutConfigurationsRequest`.
  Our checkout already has the address. Determine whether `purchase_url` accepts an
  `?email=` query param. *Failure direction: cosmetic* — the buyer retypes their email.
- **S5 — shipping address duplication.** `PaymentLegacy` carries `shipping_address`, so
  Whop's page may collect one we already have. Determine whether it can be suppressed.
  *Failure direction: cosmetic, but a checkout-abandonment risk worth measuring.*
- **S6 — `PaymentLegacy` under the pinned version.** Confirm a real
  `payment.succeeded` matches the generated type at our `WHOP_API_VERSION_DATE`, and in
  particular that `total` is the buyer-charged amount (not `amount_after_fees`, which is
  net of Whop's fees — comparing that against `grandTotal` would mismatch **every** order).

S6 is the highest-value capture: pin the version, send one test event from the dashboard
(W15), and narrow the schema on evidence.

---

## 8. Non-goals

- Subscriptions, memberships, saved payment methods, Whop's promo codes. Our `discounts`
  module already owns promotions and now works end-to-end (§1.1).
- Mirroring the catalog into Whop products for dashboard legibility. It buys nothing
  pricing needs and reintroduces the sync-outage class this migration removes.
- The `disputes` module. Still an empty placeholder; `dispute.created` is logged and
  ACKed, not acted on. Unchanged from today.
- The empty `invoices` module and the payment-receipt deferral. Out of scope.
- Anything in `apps/worker`. Still the largest gap in the platform, still separate work.
