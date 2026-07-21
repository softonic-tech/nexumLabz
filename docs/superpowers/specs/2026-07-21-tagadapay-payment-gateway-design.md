# TagadaPay as sole payment gateway

**Status:** approved 2026-07-21. Supersedes the Stripe-direct payment design in
`2026-06-11-nexumlabs-design.md` §9.

## Decision

TagadaPay replaces Stripe as the only payment gateway. Tagada is itself a
PSP orchestrator and routes to Stripe/Adyen/NMI internally, so card traffic may
still clear over Stripe rails — but this codebase no longer talks to Stripe.

There is no production data: migrations have never been applied and no real
payment has run. This is a clean swap, not a live cutover.

## Scope

**Removed.** The Stripe adapter and everything Stripe-shaped:
`payments/stripe/`, `stripe-webhook.*`, `stripe-sync.*`, the `Stripe.*` SDK
types in `payments.service.ts`, and the `stripe` dependency.

**Kept and reused.** Everything provider-neutral, with its tests:
the order state machine (`order-state.port.ts`), the transactional outbox,
idempotency, refund orchestration, `CheckoutPaymentsPort`, and
`checkout.service.ts` — which already has zero Stripe references.

**Not in scope.** Subscriptions, funnels, upsells, order bumps, promotions.
Tagada supports them; we are not adopting them in this pass.

## Constraint that drives the design

Tagada checkout items are `{ variantId, quantity }`. **Prices come from
Tagada's catalog. An amount cannot be passed in.**

Two consequences:

1. The catalog mirror is **load-bearing**, not an optimisation. A variant that
   has not synced to Tagada cannot be purchased. Sync failure is an outage.
2. Tagada decides what gets charged, which collides with the standing rule that
   the grand total is always recomputed server-side.

**Resolution.** Treat the webhook's reported amount as untrusted input. On
`payment/succeeded`, compare the reported total against our own computed order
total. On mismatch the order does **not** become `PAID`: it moves to
`PAYMENT_MISMATCH` and alerts. Our ledger stays authoritative and a silent
mispricing becomes a loud failure.

## Architecture

| Layer | Change |
| --- | --- |
| `payments/tagada/tagada.gateway.ts` | New port. Every type is the SDK's own — a wrapper, not a re-modelling, matching the rationale in the old `stripe.gateway.ts`. |
| `payments/tagada/live-tagada.gateway.ts` | Real adapter over `@tagadapay/node-sdk`. |
| `payments/testing/fake-tagada.gateway.ts` | Test double implementing the port; no casts. |
| `payments.service.ts` | `startCheckout` / `refundOrder` / `getOrderPaymentStatus` retargeted. Orchestration logic unchanged. |
| `payments/tagada-webhook.controller.ts` | Raw-body HMAC verification. Replaces the Stripe webhook controller. |
| `product-sync.service.ts` | Mirrors catalog → Tagada products/variants through the existing outbox. |
| `libs/config` | `TAGADA_API_KEY`, `TAGADA_STORE_ID`, `TAGADA_CHECKOUT_URL`, `TAGADA_WEBHOOK_SECRET`, `TAGADA_BASE_URL`. Fail-fast at boot. |

### Checkout flow

1. `checkout.service.ts` validates cart, reserves stock, creates the order
   (unchanged — it is already provider-agnostic).
2. `payments.service.startCheckout` calls
   `tagada.checkout.createSession({ storeId, items, currency, checkoutUrl })`.
3. Persist the returned `checkoutToken` on the order, then redirect the browser
   to `redirectUrl`.
4. The order becomes `PAID` **only** via a verified `payment/succeeded` webhook
   whose amount matches. The return URL renders a processing state and polls.

### Webhook verification

Non-negotiable, in this order:

1. Read the **raw body**. Tagada signs the exact bytes sent; a body that has
   been through `JSON.parse`/`JSON.stringify` will never verify.
2. Reject unless `X-TagadaPay-Signature` starts with `sha256=`.
3. `HMAC-SHA256(secret, rawBody)`, hex, compared with
   `crypto.timingSafeEqual`. Never `===`.
4. ~~Reject if `X-TagadaPay-Timestamp` is outside a 5-minute window (replay).~~
   **SUPERSEDED — see integration contract §4.3.** No such header exists on the
   CRM plane: the HMAC covers the raw body *alone*, and the SDK ships no
   timestamp handling for this plane at all. Honouring an unsigned header would
   be strictly worse than nothing, because a replayer would simply set it to
   `now`. The 5-minute window is therefore enforced on a timestamp **inside the
   signed body** — a value the HMAC covers, which is the same property Stripe's
   `t=` provides — and, because no timestamp field is proven to exist, it is
   **conditional**: a delivery carrying none is not rejected. That leaves
   `ProviderEvent` as the only *unconditional* replay defence, which raises its
   criticality above what this document assumed. The gap is logged once per
   process and tracked as spike gate S1.
5. Dedupe before any side effect, inside the same transaction as the state
   change, via the `ProviderEvent` table. **This includes the alert raised for a
   body whose signature verified but whose shape did not parse** — that write is
   reachable by replay too, so it is keyed on the SHA-256 of the raw body and
   goes through the same table. "Any side effect" means any.
6. Only then parse and act.

### Schema

- `enum PaymentProvider { TAGADA }` — `STRIPE` removed.
- `OrderStatus` gains `PAYMENT_MISMATCH`.
- Provider-neutral renames: `stripeProductId` → `providerProductId`,
  `stripePriceId` → `providerVariantId`, `stripeCheckoutSessionId` →
  `providerCheckoutToken`, `stripePaymentIntentId` → `providerPaymentId`,
  `stripeChargeId` → `providerTransactionId`, `stripeRefundId` →
  `providerRefundId`, `stripeDisputeId` → `providerDisputeId`.
- `StripeEvent` → `ProviderEvent`, keyed on the dedupe identity below.

## Open questions — resolve from SDK types before implementing

These are **not** documented. Do not guess; read the `.d.ts` files shipped in
`@tagadapay/node-sdk` and encode what they actually say.

1. **Order correlation.** No documented `metadata` field on a checkout session.
   Plan: persist the returned `checkoutToken` on the order and correlate inbound
   webhooks by it. Verify the webhook payload actually carries it. If it does
   not, use `cartToken` to carry our order id and confirm it round-trips.
2. **Event dedupe identity.** The idempotency guarantee assumes a unique event
   id. If the payload exposes one, use it as the `ProviderEvent` primary key. If
   it genuinely does not, fall back to a composite of
   `(eventType, paymentId, status, timestamp)` and **document the weakness in
   code** rather than implying a guarantee that does not exist.

## Testing

- Unit: gateway port fake, no network. Webhook verification gets its own suite —
  valid signature, tampered body, wrong secret, absent header, replayed
  timestamp, duplicate event id.
- The amount-mismatch path is a required test, not an edge case.
- `apps/api-e2e`: the testcontainers harness exists with zero specs. Add a
  real-Postgres test proving webhook dedupe holds under a concurrent replay.

## Rollback

Stripe is removed in a dedicated commit, last, after Tagada is green. Reverting
that one commit restores the Stripe adapter.
