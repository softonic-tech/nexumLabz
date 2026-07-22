/**
 * The version of the terms a customer is accepting when they check out.
 *
 * `createCheckoutSessionSchema` requires `acceptedTermsVersion` and the API
 * stores it on the order, because "the customer agreed to our terms" is only a
 * defensible statement if we can say WHICH terms — the ones published on the day
 * they bought, not the ones on the site today. That record is what an EU
 * consumer-law dispute turns on.
 *
 * IT IS A CONSTANT AND NOT AN ENV VAR ON PURPOSE. The value must change in the
 * same commit as the copy in `apps/storefront/src/app/[locale]/terms/`, and a
 * deployment variable can drift from the page it describes without anyone
 * noticing. Bump this whenever that page changes materially.
 *
 * Format: `YYYY-MM`. Max 32 characters per the contract.
 */
export const TERMS_VERSION = "2026-01";
