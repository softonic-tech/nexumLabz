import type { ErrorCode } from "@nexum/contracts";
import { isApiError } from "@/lib/api";

/**
 * Which translated sentence a failed "add to cart" deserves.
 *
 * WHY A MAP AND NOT `error.message`. With the platform client that string is
 * `API request failed (409 OUT_OF_STOCK): …` — untranslated English, in a store
 * whose default language is Spanish, shown to the customer. `ApiError.code` is a
 * CLOSED enum from `@nexum/contracts`, so branching on it gives a translated
 * string for every case the API can actually return, and the `Record` type means
 * adding a code to the contract without adding copy here is a compile error
 * rather than a blank alert.
 *
 * IT LIVES IN `lib/` RATHER THAN BESIDE A BUTTON because two surfaces now add to
 * the cart — the product's own variant and the add-ons chosen alongside it — and
 * they fail in exactly the same ways. A second copy of this map is how one of
 * them starts showing a stale sentence for a code the other already handles.
 *
 * THE KEYS ARE READ THROUGH A VARIABLE, so `i18n/messages.test.ts`'s source
 * scanner cannot see them: it resolves literal `t("…")` arguments only. That
 * file closes the gap by hand, driving its assertion off this map — so a new
 * code is a compile error here and a test failure there until both catalogues
 * carry the sentence.
 */
export const ADD_TO_CART_ERROR_KEY = {
  OUT_OF_STOCK: "errors.outOfStock",
  VALIDATION_FAILED: "errors.invalidQuantity",
  NOT_FOUND: "errors.unavailable",
  CONFLICT: "errors.unavailable",
  FORBIDDEN: "errors.unavailable",
  UNAUTHENTICATED: "errors.unavailable",
  ILLEGAL_STATE_TRANSITION: "errors.unavailable",
  IDEMPOTENCY_KEY_REUSED: "errors.unavailable",
  PRICE_CHANGED: "errors.priceChanged",
  RATE_LIMITED: "errors.rateLimited",
  PAYMENT_FAILED: "errors.generic",
  INTERNAL_ERROR: "errors.generic",
} as const satisfies Record<ErrorCode, string>;

/**
 * The message key for a rejected add.
 *
 * A NON-`ApiError` (a dropped connection, a DNS failure, an aborted fetch) maps
 * to the generic key deliberately: it never reached our exception filter, so we
 * know nothing about the cart's state and must not claim the item is out of
 * stock.
 */
export function addToCartMessageKey(error: unknown): string {
  if (!isApiError(error) || error.code === null) return "errors.generic";
  return ADD_TO_CART_ERROR_KEY[error.code];
}
