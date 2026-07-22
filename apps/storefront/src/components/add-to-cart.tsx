"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { ErrorCode } from "@nexum/contracts";
import { useCart, MAX_LINE_QUANTITY } from "@/components/cart-provider";
import { isApiError } from "@/lib/api";

type Status = "idle" | "adding" | "added" | "error";

/**
 * The API error codes this button can produce, mapped to a message key under
 * the `product` namespace.
 *
 * WHY A MAP AND NOT `error.message`. The previous version rendered the thrown
 * error's `message` straight into a `role="alert"`. With the platform client
 * that string is `API request failed (409 OUT_OF_STOCK): …` — untranslated
 * English, in a store whose default language is Spanish, shown to the customer.
 * `ApiError.code` is a CLOSED enum from `@nexum/contracts`, so branching on it
 * gives a translated string for every case the API can actually return, and the
 * `Record` type means adding a code to the contract without adding copy here is
 * a compile error rather than a blank alert.
 */
const ERROR_MESSAGE_KEY = {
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

interface AddToCartProps {
  /**
   * The VARIANT to add. The variant is the sellable unit — it carries the SKU,
   * the price and the stock — so there is no product-level add: a product with
   * two sizes has no single price to charge.
   */
  variantId: string;
  /** Rendered disabled when the variant cannot currently be bought. */
  disabled?: boolean;
}

export function AddToCart({ variantId, disabled = false }: AddToCartProps) {
  const t = useTranslations("product");
  const { add } = useCart();
  const [rawQty, setRawQty] = useState("1");
  const [status, setStatus] = useState<Status>("idle");
  const [errorKey, setErrorKey] = useState<string | null>(null);

  // Clamped to the API's per-line ceiling as well as its floor: posting 100 is
  // a 400 the shopper would experience as a dead button.
  const qty = Math.min(MAX_LINE_QUANTITY, Math.max(1, parseInt(rawQty, 10) || 1));

  async function handleAdd() {
    setStatus("adding");
    setErrorKey(null);
    try {
      await add(variantId, qty);
      setStatus("added");
      setTimeout(() => setStatus("idle"), 2000);
    } catch (error: unknown) {
      setStatus("error");
      setErrorKey(messageKeyFor(error));
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <input
        type="number"
        min={1}
        max={MAX_LINE_QUANTITY}
        value={rawQty}
        onChange={(e) => setRawQty(e.target.value)}
        onBlur={() => setRawQty(String(qty))}
        aria-label={t("quantity")}
        className="w-20 rounded border border-line bg-paper px-3 py-3 text-ink"
      />
      <button
        onClick={handleAdd}
        disabled={disabled || status === "adding"}
        className="rounded bg-accent px-6 py-3 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-50"
      >
        {status === "adding" ? t("adding") : status === "added" ? t("added") : t("addToCart")}
      </button>
      {status === "error" && errorKey !== null && (
        <span role="alert" className="text-sm text-red-600">
          {t(errorKey)}
        </span>
      )}
    </div>
  );
}

/**
 * Which translated message a failure deserves.
 *
 * A NON-`ApiError` (a dropped connection, a DNS failure, an aborted fetch) maps
 * to the generic key deliberately: it never reached our exception filter, so we
 * know nothing about the cart's state and must not claim the item is out of
 * stock.
 */
function messageKeyFor(error: unknown): string {
  if (!isApiError(error) || error.code === null) return "errors.generic";
  return ERROR_MESSAGE_KEY[error.code];
}
