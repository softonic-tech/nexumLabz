import { toMinor } from "@nexum/contracts";

import {
  FakePaymentsRepository,
  orderLine as baseOrderLine,
  orderSnapshot as baseOrderSnapshot,
  paymentSnapshot as basePaymentSnapshot,
} from "../testing/payments.fakes";
import type {
  OrderLineSnapshot,
  OrderSnapshot,
  PaymentSnapshot,
} from "../repository/payments.repository";
import { signTagadaBody } from "./tagada-signature";

/**
 * Webhook-flavoured setup on top of the module's ONE fake repository.
 *
 * There is deliberately no `FakeWebhookRepository` here any more. This lane and
 * the checkout/refund lane were written in parallel and each grew its own class
 * implementing `PaymentsRepository`; they have been merged into
 * `testing/payments.fakes.ts`. Two fakes for one port lets a change break an
 * invariant in one while every suite using the other stays green, and it gives
 * "how does the repository behave?" two answers that drift.
 *
 * What survives here is the part that is genuinely webhook-specific: the fixed
 * ids the suites correlate on, builders whose DEFAULTS describe an order that
 * has already reached the payment page (`AWAITING_PAYMENT`, checkout token set)
 * rather than a fresh one, and the signed-request helpers.
 */

export { FakePaymentsRepository } from "../testing/payments.fakes";
export type {
  RecordedOrderEvent,
  RecordedOutbox,
  RecordedProviderEvent,
} from "../testing/payments.fakes";

// ---------------------------------------------------------------------------
// Fixed ids the webhook suites correlate on
// ---------------------------------------------------------------------------

export const TEST_ORDER_ID = "11111111-1111-4111-8111-111111111111";
export const TEST_CHECKOUT_TOKEN = "chk_test_token";
export const TEST_PROVIDER_ORDER_ID = "tgd_order_777";
export const TEST_PAYMENT_ID = "tgd_pay_123";

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

/**
 * An order as it exists when a webhook arrives: already redirected to the
 * hosted page, so AWAITING_PAYMENT with a correlation handle persisted.
 *
 * The shared builder's default is a PENDING order with no token, which is right
 * for the checkout suites and wrong for every test here — a webhook for an order
 * that never opened a checkout is a different scenario entirely.
 */
export function orderSnapshot(overrides: Partial<OrderSnapshot> = {}): OrderSnapshot {
  return baseOrderSnapshot({
    id: TEST_ORDER_ID,
    status: "AWAITING_PAYMENT",
    providerCheckoutToken: TEST_CHECKOUT_TOKEN,
    providerOrderId: null,
    ...overrides,
  });
}

export function orderLine(overrides: Partial<OrderLineSnapshot> = {}): OrderLineSnapshot {
  return baseOrderLine({
    id: "line-1",
    productName: "Creatine Monohydrate",
    variantName: "500 g",
    sku: "NX-CRE-500",
    unitPriceGross: toMinor(4999),
    lineTotalGross: toMinor(4999),
    ...overrides,
  });
}

/**
 * The payment row `startCheckout` leaves behind: recorded before TagadaPay has
 * minted a payment id, so `providerPaymentId` is null and the webhook is what
 * backfills it.
 */
export function paymentSnapshot(
  overrides: Partial<PaymentSnapshot> = {},
): PaymentSnapshot {
  return basePaymentSnapshot({
    id: "payment-1",
    orderId: TEST_ORDER_ID,
    status: "PROCESSING",
    providerPaymentId: null,
    providerTransactionId: null,
    ...overrides,
  });
}

/** A repository seeded with the standard awaiting-payment order. */
export function seededRepository(
  order: OrderSnapshot = orderSnapshot(),
): FakePaymentsRepository {
  const repository = new FakePaymentsRepository();
  repository.seedOrder(order, [orderLine()]);
  return repository;
}

// ---------------------------------------------------------------------------
// Signed-request helpers
// ---------------------------------------------------------------------------

/**
 * The webhook secret used across the webhook suites. Never a real value.
 *
 * Kept byte-identical to `TEST_TAGADA_WEBHOOK_SECRET` in `@nexum/testing`, which
 * `apps/api-e2e` uses. This file cannot import it: `@nexum/testing` is
 * `type:testing` and this module is compiled into the application program (it is
 * not a `.test.ts`), so importing it here would pull a test library into the
 * shipped build.
 */
export const TEST_TAGADA_WEBHOOK_SECRET =
  "tgd_whsec_test_secret_for_unit_tests_only_0123456789";

export interface SignedTagadaWebhook {
  /** Exact bytes to POST. Must reach the controller UNPARSED. */
  readonly payload: string;
  /** Value for the `X-TagadaPay-Signature` header. */
  readonly signature: string;
  /** The same bytes as a Buffer, which is what `request.rawBody` carries. */
  readonly rawBody: Buffer;
}

/**
 * A GENUINE TagadaPay CRM signature, produced by the same function the verifier
 * uses.
 *
 * Why this and not a stub that returns a canned event: if the suites bypassed
 * verification, the raw-body path would never run, and the single most common
 * webhook defect — the body arriving JSON-parsed so every signature check fails
 * — would pass every test and fail every real delivery.
 */
export function buildSignedTagadaEvent(
  event: Readonly<Record<string, unknown>>,
  secret: string = TEST_TAGADA_WEBHOOK_SECRET,
): SignedTagadaWebhook {
  // JSON.stringify output IS the signed byte sequence. Re-serialising it
  // anywhere downstream changes key order or whitespace and breaks the
  // signature.
  const payload = JSON.stringify(event);
  const rawBody = Buffer.from(payload, "utf8");

  return { payload, rawBody, signature: signTagadaBody(rawBody, secret) };
}

/**
 * A well-formed signature computed with the WRONG secret.
 *
 * Every webhook controller needs a test proving this is rejected. An endpoint
 * that accepts mis-signed payloads lets anyone on the internet mark any order
 * PAID.
 */
export function buildForgedTagadaEvent(
  event: Readonly<Record<string, unknown>>,
): SignedTagadaWebhook {
  return buildSignedTagadaEvent(event, "attacker-controlled-secret-value-0123456789");
}

/** A minimal `payment/succeeded` body that correlates by `checkoutToken`. */
export function paymentSucceededEvent(
  overrides: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id: "evt_tgd_0001",
    type: "payment/succeeded",
    occurredAt: new Date().toISOString(),
    checkoutToken: TEST_CHECKOUT_TOKEN,
    orderId: TEST_PROVIDER_ORDER_ID,
    paymentId: TEST_PAYMENT_ID,
    status: "captured",
    amount: 4999,
    currency: "EUR",
    ...overrides,
  };
}
