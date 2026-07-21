import type { Payment, Product, Webhook } from "@tagadapay/node-sdk";

import type { TagadaProductCreateResult } from "../tagada/tagada.gateway";

/**
 * Minimal-but-REAL TagadaPay objects for tests.
 *
 * Typed with the SDK's own types, so if an upgrade adds a required field the
 * fixtures stop compiling instead of silently describing a shape TagadaPay no
 * longer sends.
 *
 * Only the fields this module actually reads carry meaningful values. That is
 * deliberate: a fixture that invents plausible values for thirty unread fields
 * is thirty more things to keep in sync for no test coverage.
 *
 * MONEY FIELDS ARE INTEGER MINOR UNITS here, matching the rest of the codebase.
 * The CRM plane does not document its unit — its fields are bare `number`,
 * unlike the processing plane's `amountMinor` — and that ambiguity is resolved
 * loudly at the webhook boundary, not quietly in a fixture.
 */

export function tagadaPayment(overrides: Partial<Payment> = {}): Payment {
  return {
    id: "pay_test_1",
    accountId: "acct_test",
    storeId: "store_test",
    customerId: "cus_test",
    orderId: "ord_tagada_test",
    amount: 4999,
    currency: "EUR",
    status: "captured",
    mode: "purchase",
    isDisputed: false,
    createdAt: "2026-07-21T10:00:00.000Z",
    updatedAt: "2026-07-21T10:00:00.000Z",
    ...overrides,
  };
}

export function tagadaProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "prod_tagada_test",
    accountId: "acct_test",
    storeId: "store_test",
    name: "Test product",
    active: true,
    createdAt: "2026-07-21T10:00:00.000Z",
    updatedAt: "2026-07-21T10:00:00.000Z",
    ...overrides,
  };
}

/**
 * What `products.create` returns — the shape `ProductSyncService` reads to
 * populate `providerProductId` and `providerVariantId`.
 */
export function tagadaProductCreateResult(
  overrides: Partial<TagadaProductCreateResult> = {},
): TagadaProductCreateResult {
  return {
    id: "prod_tagada_test",
    variants: [
      { id: "var_tagada_test_1", name: "Default", prices: [{ id: "price_tagada_test_1" }] },
    ],
    ...overrides,
  };
}

/**
 * A plausible refund response.
 *
 * The SDK declares `payments.refund` as returning `unknown`, so this builder
 * returns a `Record<string, unknown>` rather than pretending to a type nobody
 * has verified. `tagadaRefundResultSchema` is what turns it into an id.
 */
export function tagadaRefundResult(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: "ref_tagada_test_1",
    status: "refunded",
    amount: 4999,
    currency: "EUR",
    ...overrides,
  };
}

export function tagadaWebhook(overrides: Partial<Webhook> = {}): Webhook {
  return {
    id: "wh_tagada_test",
    storeId: "store_test",
    url: "https://api.example.test/webhooks/tagada",
    // A fixture secret, never a real one — 32 chars so it satisfies the same
    // floor the config schema enforces.
    secret: "t".repeat(32),
    eventTypes: ["payment/succeeded", "order/paid"],
    enabled: true,
    createdAt: "2026-07-21T10:00:00.000Z",
    ...overrides,
  };
}
