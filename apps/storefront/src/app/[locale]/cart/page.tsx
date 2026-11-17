"use client";

import { Fragment } from "react";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { formatMoney, type Minor } from "@nexum/money";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { Link } from "@/i18n/navigation";
import { MAX_LINE_QUANTITY, useCart } from "@/components/cart-provider";
import { CartDiscountForm } from "@/components/cart-discount-form";
import { CartProblems, isCheckoutBlocked } from "@/components/cart-problems";
import { FreeShippingHint } from "@/components/free-shipping-hint";
import { CartPromoStrip, FreeCartLine } from "@/components/promo";
import { useFreeShippingThreshold } from "@/lib/cart/use-free-shipping-threshold";
import { useTrackCartOnce } from "@/lib/analytics/use-track-cart";

/**
 * The basket.
 *
 * STILL A REAL PAGE, now that a drawer exists. `/cart` is a URL people bookmark
 * and share, it is what a visitor with JavaScript disabled gets from the header
 * link, and it is the wide layout the drawer cannot be. The drawer is an
 * addition to it, not a replacement — see `components/cart-drawer.tsx`.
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
 *    line-level blockers, and which of them block is decided ONCE, in
 *    `@/components/cart-problems` — shared with the drawer, because two surfaces
 *    that answer that question differently is a customer refused on one screen
 *    and charged from the other.
 */
export default function CartPage() {
  const t = useTranslations("cart");
  const activeLocale = useLocale();
  const locale = isStorefrontLocale(activeLocale)
    ? activeLocale
    : DEFAULT_STOREFRONT_LOCALE;
  const { cart, update, remove } = useCart();
  useTrackCartOnce("view_cart", true, cart);
  const freeShippingThreshold = useFreeShippingThreshold();
  const items = cart?.items ?? [];
  const problems = cart?.problems ?? [];
  const blocked = isCheckoutBlocked(problems);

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

          {cart?.promotion != null && <CartPromoStrip />}

          <ul className="mt-8 divide-y divide-line rounded-lg border border-line bg-surface">
            {items.map((item) => (
              <Fragment key={item.id}>
                <li className="flex items-center gap-4 p-4">
                  <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded bg-surface">
                    {item.imageUrl && (
                      <Image
                        src={item.imageUrl}
                        alt={item.name}
                        fill
                        className="object-cover"
                        sizes="64px"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-ink">{item.name}</p>
                    {item.variantName && (
                      <p className="truncate text-sm text-muted2">
                        {item.variantName}
                      </p>
                    )}
                    <div className="mt-1 flex items-center gap-2 text-sm">
                      <button
                        aria-label={t("decrease")}
                        onClick={() =>
                          update(item.id, Math.max(1, item.quantity - 1))
                        }
                        className="rounded border border-line px-2 text-ink hover:border-accent"
                      >
                        −
                      </button>
                      <span className="w-8 text-center text-ink">
                        {item.quantity}
                      </span>
                      <button
                        aria-label={t("increase")}
                        // Clamped to the API's per-line ceiling: sending 100 is a
                        // 400 the shopper would experience as a dead button.
                        onClick={() =>
                          update(
                            item.id,
                            Math.min(MAX_LINE_QUANTITY, item.quantity + 1),
                          )
                        }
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
                  <span className="font-figure text-ink">
                    {money(item.lineTotalGross)}
                  </span>
                </li>
                {item.freeQuantity > 0 && <FreeCartLine item={item} />}
              </Fragment>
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
            {cart && (
              <div className="mt-6">
                <FreeShippingHint
                  totals={cart.totals}
                  threshold={freeShippingThreshold}
                  locale={locale}
                />
              </div>
            )}
            <div className="mt-6 flex items-center justify-between border-t border-line pt-6">
              <div>
                <p className="text-sm text-muted">{t("total")}</p>
                <p className="font-figure text-2xl text-ink">
                  {cart && money(cart.totals.grandTotal)}
                </p>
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
