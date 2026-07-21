import type Stripe from "stripe";

/**
 * Minimal-but-REAL Stripe objects for tests.
 *
 * These are typed with the SDK's own types and built with `satisfies`, so if a
 * future SDK upgrade adds a required field the fixtures stop compiling instead
 * of silently describing a shape Stripe no longer sends.
 *
 * Only the fields this module actually reads carry meaningful values; the rest
 * are the SDK's documented defaults. That is deliberate — a fixture that
 * invents plausible values for fifty unread fields is fifty more things to keep
 * in sync for no test coverage.
 */

export function stripeCheckoutSession(
  overrides: Partial<Stripe.Checkout.Session> = {},
): Stripe.Checkout.Session {
  const base = {
    id: "cs_test_session",
    object: "checkout.session",
    adaptive_pricing: null,
    after_expiration: null,
    allow_promotion_codes: null,
    amount_subtotal: 0,
    amount_total: 0,
    automatic_tax: { enabled: false, liability: null, provider: null, status: null },
    billing_address_collection: null,
    cancel_url: null,
    client_reference_id: null,
    client_secret: null,
    collected_information: null,
    consent: null,
    consent_collection: null,
    created: 1_700_000_000,
    currency: "eur",
    currency_conversion: null,
    custom_fields: [],
    custom_text: {
      after_submit: null,
      shipping_address: null,
      submit: null,
      terms_of_service_acceptance: null,
    },
    customer: null,
    customer_creation: null,
    customer_details: null,
    customer_email: null,
    discounts: null,
    expires_at: 1_700_003_600,
    invoice: null,
    invoice_creation: null,
    livemode: false,
    locale: null,
    metadata: {},
    mode: "payment",
    origin_context: null,
    payment_intent: null,
    payment_link: null,
    payment_method_collection: null,
    payment_method_configuration_details: null,
    payment_method_options: null,
    payment_method_types: ["card"],
    payment_status: "paid",
    permissions: null,
    phone_number_collection: { enabled: false },
    recovered_from: null,
    saved_payment_method_options: null,
    setup_intent: null,
    shipping_address_collection: null,
    shipping_cost: null,
    shipping_options: [],
    status: "complete",
    submit_type: null,
    subscription: null,
    success_url: null,
    total_details: null,
    ui_mode: "hosted",
    url: "https://checkout.stripe.com/c/pay/cs_test_session",
    wallet_options: null,
  } satisfies Stripe.Checkout.Session;

  return Object.assign({}, base, overrides);
}

export function stripeRefund(overrides: Partial<Stripe.Refund> = {}): Stripe.Refund {
  const base = {
    id: "re_test_refund",
    object: "refund",
    amount: 0,
    balance_transaction: null,
    charge: null,
    created: 1_700_000_000,
    currency: "eur",
    metadata: {},
    payment_intent: null,
    reason: null,
    receipt_number: null,
    source_transfer_reversal: null,
    status: "succeeded",
    transfer_reversal: null,
  } satisfies Stripe.Refund;

  return Object.assign({}, base, overrides);
}

export function stripeCoupon(overrides: Partial<Stripe.Coupon> = {}): Stripe.Coupon {
  const base = {
    id: "co_test_coupon",
    object: "coupon",
    amount_off: null,
    created: 1_700_000_000,
    currency: null,
    duration: "once",
    duration_in_months: null,
    livemode: false,
    max_redemptions: null,
    metadata: {},
    name: null,
    percent_off: null,
    redeem_by: null,
    times_redeemed: 0,
    valid: true,
  } satisfies Stripe.Coupon;

  return Object.assign({}, base, overrides);
}

export function stripeProduct(overrides: Partial<Stripe.Product> = {}): Stripe.Product {
  const base = {
    id: "prod_test_product",
    object: "product",
    active: true,
    created: 1_700_000_000,
    description: null,
    images: [],
    livemode: false,
    marketing_features: [],
    metadata: {},
    name: "Test product",
    package_dimensions: null,
    shippable: null,
    tax_code: null,
    type: "good",
    updated: 1_700_000_000,
    url: null,
  } satisfies Stripe.Product;

  return Object.assign({}, base, overrides);
}

export function stripePrice(overrides: Partial<Stripe.Price> = {}): Stripe.Price {
  const base = {
    id: "price_test_price",
    object: "price",
    active: true,
    billing_scheme: "per_unit",
    created: 1_700_000_000,
    currency: "eur",
    custom_unit_amount: null,
    livemode: false,
    lookup_key: null,
    metadata: {},
    nickname: null,
    product: "prod_test_product",
    recurring: null,
    tax_behavior: "inclusive",
    tiers_mode: null,
    transform_quantity: null,
    type: "one_time",
    unit_amount: 1000,
    unit_amount_decimal: "1000",
  } satisfies Stripe.Price;

  return Object.assign({}, base, overrides);
}
