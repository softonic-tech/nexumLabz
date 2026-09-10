"use client";

import { useTranslations } from "next-intl";
import type { Cart, CartProblem } from "@nexum/contracts";

/**
 * Server-computed cart blockers, and the single decision about which of them
 * stop a checkout.
 *
 * EXTRACTED FROM THE CART PAGE because it now has a second caller: the cart
 * drawer. Two surfaces that answer "may this basket proceed?" differently is a
 * customer who is refused on one screen and charged from the other, and the
 * copy of a `Record` over a closed enum is exactly the kind of near-identical
 * duplicate this codebase already learned to hoist once (see
 * `lib/catalog/view.ts`).
 */

/**
 * Problem codes that must STOP a checkout, mapped to their message key.
 *
 * `PRICE_CHANGED` is the one code that does not block. A price that moved is a
 * fact the customer is entitled to see before paying, but it is not an obstacle:
 * the checkout re-prices from live variants anyway, so the figure they confirm
 * is the figure they are charged. Everything else — no stock, not enough stock,
 * withdrawn product, over the per-line cap, cannot ship to the destination —
 * would become a failed payment or a cancelled order, and discovering that after
 * the card is charged is the outcome this list exists to prevent.
 *
 * Typed as a total `Record` over the contract's closed enum, so adding a code to
 * `cartProblemSchema` without deciding here whether it blocks is a compile error.
 */
const PROBLEM_MESSAGE_KEY = {
  OUT_OF_STOCK: "outOfStock",
  INSUFFICIENT_STOCK: "insufficientStock",
  PRODUCT_UNAVAILABLE: "productUnavailable",
  PRICE_CHANGED: "priceChanged",
  QUANTITY_EXCEEDS_MAX: "quantityExceedsMax",
  COUNTRY_RESTRICTED: "countryRestricted",
} as const satisfies Record<CartProblem["code"], string>;

const BLOCKING: Readonly<Record<CartProblem["code"], boolean>> = {
  OUT_OF_STOCK: true,
  INSUFFICIENT_STOCK: true,
  PRODUCT_UNAVAILABLE: true,
  PRICE_CHANGED: false,
  QUANTITY_EXCEEDS_MAX: true,
  COUNTRY_RESTRICTED: true,
};

/** Whether this set of problems must prevent the customer reaching `/checkout`. */
export function isCheckoutBlocked(problems: readonly CartProblem[]): boolean {
  return problems.some((problem) => BLOCKING[problem.code]);
}

export interface CartProblemsProps {
  readonly cart: Cart;
  readonly problems: readonly CartProblem[];
  readonly blocked: boolean;
  /** Tightens the panel for the drawer, which is a 400px column on a phone. */
  readonly compact?: boolean;
}

/**
 * The blocker panel.
 *
 * NOTE WHAT IS NOT RENDERED: `problem.message`. The API sends one, and it is
 * server-worded English written for a log line. Displaying it on a Spanish-first
 * storefront would be an untranslated string in front of the customer, so this
 * switches on `problem.code` — a closed enum — against `messages/{es,en}.json`
 * and uses the server's prose for nothing.
 */
export function CartProblems({ cart, problems, blocked, compact = false }: CartProblemsProps) {
  const t = useTranslations("cart.problems");

  return (
    <div
      role="alert"
      data-testid="cart-problems"
      className={`rounded-lg border border-red-300 bg-red-50 ${compact ? "p-4" : "mt-8 p-5"}`}
    >
      <p className="text-sm font-medium text-red-800">{t("heading")}</p>
      <ul className="mt-3 space-y-1 text-sm text-red-700">
        {problems.map((problem) => {
          // The line may already be gone — a problem referencing a removed item
          // still deserves a sentence rather than "undefined: sold out".
          const name =
            cart.items.find((item) => item.id === problem.itemId)?.name ?? t("unknownItem");
          return (
            <li key={`${problem.itemId}-${problem.code}`}>
              {t(PROBLEM_MESSAGE_KEY[problem.code], {
                name,
                count: problem.availableQuantity ?? 0,
              })}
            </li>
          );
        })}
      </ul>
      {blocked && <p className="mt-3 text-sm text-red-800">{t("blocked")}</p>}
    </div>
  );
}
