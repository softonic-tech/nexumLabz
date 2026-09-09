"use client";

import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import type { Cart, CartProblem } from "@nexum/contracts";
import { formatMoney, type Minor } from "@nexum/money";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { Link } from "@/i18n/navigation";
import { MAX_LINE_QUANTITY, useCart } from "@/components/cart-provider";
import { CartDiscountForm } from "@/components/cart-discount-form";

/**
 * The basket.
 *
 * FOUR PROPERTIES OF THE CART MODEL THAT THIS PAGE MUST NOT GET WRONG:
 *
 *  * CHECKOUT IS NOT A URL. `POST /v1/checkout` needs an email, a shipping
 *    address, a shipping method and an accepted terms version, none of which
 *    this page collects — so the button links into the storefront's own
 *    `/checkout` route, and the server recomputes every figure from the cart it
 *    owns. The browser never proposes an amount.
 *  * AMOUNTS ARE INTEGER MINOR UNITS. This page formats branded `Minor` values
 *    with `@nexum/money` directly. Never divide by 100 at a call site, and never
 *    route an amount through a string parser on the way to the screen.
 *  * TAX IS NOT ADDITIVE. `totals.taxTotal` is the VAT component ALREADY INSIDE
 *    `grandTotal` (EU prices are displayed VAT-inclusive), so it is informational
 *    and must never be added to a subtotal on screen. This page shows the grand
 *    total only, which is the one figure that cannot be assembled wrongly.
 *  * THE CART CAN REFUSE TO PROCEED. `cart.problems` is a server-computed list of
 *    line-level blockers; see `BLOCKING` below.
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

export default function CartPage() {
  const t = useTranslations("cart");
  const activeLocale = useLocale();
  const locale = isStorefrontLocale(activeLocale) ? activeLocale : DEFAULT_STOREFRONT_LOCALE;
  const { cart, update, remove } = useCart();
  const items = cart?.items ?? [];
  const problems = cart?.problems ?? [];
  const blocked = problems.some((problem) => BLOCKING[problem.code]);

  const money = (amount: Minor): string =>
    cart ? formatMoney(amount, cart.totals.currency, locale) : "";

  return (
    <div className="mx-auto max-w-4xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-ink">{t("heading")}</h1>

      {items.length === 0 ? (
        <div className="mt-10 rounded-lg border border-line bg-surface p-10 text-center">
          <p className="text-muted">{t("empty")}</p>
          <Link
            href="/products"
            className="mt-4 inline-block rounded bg-accent px-6 py-3 text-sm font-medium text-white hover:opacity-90"
          >
            {t("browse")}
          </Link>
        </div>
      ) : (
        <>
          {problems.length > 0 && cart && (
            <CartProblems cart={cart} problems={problems} blocked={blocked} />
          )}

          <ul className="mt-8 divide-y divide-line rounded-lg border border-line bg-surface">
            {items.map((item) => (
              <li key={item.id} className="flex items-center gap-4 p-4">
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded bg-surface">
                  {item.imageUrl && (
                    <Image src={item.imageUrl} alt={item.name} fill className="object-cover" sizes="64px" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-ink">{item.name}</p>
                  {item.variantName && (
                    <p className="truncate text-sm text-muted2">{item.variantName}</p>
                  )}
                  <div className="mt-1 flex items-center gap-2 text-sm">
                    <button
                      aria-label={t("decrease")}
                      onClick={() => update(item.id, Math.max(1, item.quantity - 1))}
                      className="rounded border border-line px-2 text-ink hover:border-accent"
                    >
                      −
                    </button>
                    <span className="w-8 text-center text-ink">{item.quantity}</span>
                    <button
                      aria-label={t("increase")}
                      // Clamped to the API's per-line ceiling: sending 100 is a
                      // 400 the shopper would experience as a dead button.
                      onClick={() => update(item.id, Math.min(MAX_LINE_QUANTITY, item.quantity + 1))}
                      className="rounded border border-line px-2 text-ink hover:border-accent"
                    >
                      +
                    </button>
                    <button
                      onClick={() => remove(item.id)}
                      className="ml-3 text-muted2 hover:text-red-600"
                    >
                      {t("remove")}
                    </button>
                  </div>
                </div>
                <span className="font-mono text-ink">{money(item.lineTotalGross)}</span>
              </li>
            ))}
          </ul>

          {/* A COLUMN WRAPPER, not the flex row this used to be. The coupon
              panel is a full-width line ABOVE the total, and leaving
              `flex items-center justify-between` on the outer element would
              have laid it out as a third sibling beside the total and the
              button. The row is preserved verbatim one level in, so the total
              and the checkout button render exactly as they did. */}
          <div
            data-testid="cart-totals-panel"
            className="mt-6 rounded-lg border border-line bg-surface p-6"
          >
            <CartDiscountForm />
            <div className="mt-6 flex items-center justify-between border-t border-line pt-6">
              <div>
                <p className="text-sm text-muted">{t("total")}</p>
                <p className="font-mono text-2xl text-ink">{cart && money(cart.totals.grandTotal)}</p>
              </div>
              {blocked ? (
                // A DISABLED SPAN, not a disabled <Link>. next-intl's Link renders
                // an <a>, and a disabled attribute on an anchor does nothing at
                // all — the customer would still reach a checkout the server is
                // about to refuse.
                <span
                  aria-disabled="true"
                  data-testid="checkout-blocked"
                  className="cursor-not-allowed rounded bg-accent px-8 py-3 text-sm font-medium text-white opacity-40"
                >
                  {t("checkout")}
                </span>
              ) : (
                <Link
                  href="/checkout"
                  className="rounded bg-accent px-8 py-3 text-sm font-medium text-white hover:opacity-90"
                >
                  {t("checkout")}
                </Link>
              )}
            </div>
          </div>
          <p className="mt-3 text-xs text-muted2">{t("secureNote")}</p>
        </>
      )}
    </div>
  );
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
function CartProblems({
  cart,
  problems,
  blocked,
}: {
  cart: Cart;
  problems: readonly CartProblem[];
  blocked: boolean;
}) {
  const t = useTranslations("cart.problems");

  return (
    <div
      role="alert"
      data-testid="cart-problems"
      className="mt-8 rounded-lg border border-red-300 bg-red-50 p-5"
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
