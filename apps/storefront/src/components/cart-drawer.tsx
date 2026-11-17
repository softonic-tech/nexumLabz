"use client";

import { Fragment, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import type { CartItem } from "@nexum/contracts";
import { formatMoney, type Minor } from "@nexum/money";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";

import { Link } from "@/i18n/navigation";
import { MAX_LINE_QUANTITY, useCart } from "@/components/cart-provider";
import { CartDiscountForm } from "@/components/cart-discount-form";
import { CartProblems, isCheckoutBlocked } from "@/components/cart-problems";
import { FreeShippingHint } from "@/components/free-shipping-hint";
import { CartPromoStrip, FreeCartLine, FreeCartPack } from "@/components/promo";
import { useFreeShippingThreshold } from "@/lib/cart/use-free-shipping-threshold";
import { groupCartItems } from "@/lib/cart/group-pack-lines";
import { useModalDialog } from "@/lib/dialog/use-modal-dialog";
import { useTrackCartOnce } from "@/lib/analytics/use-track-cart";

/**
 * The basket, as a slide-over panel.
 *
 * WHAT THIS IS NOT: a replacement for `/cart`. That route stays — it is a URL
 * people bookmark and share, and it is what the header link still does for a
 * visitor without JavaScript. This is the enhancement layered over it.
 *
 * WHAT IT CANNOT DO: complete a checkout. `POST /v1/checkout` needs an email
 * address and a shipping-rate id from `POST /v1/shipping/quote`, and a drawer
 * collects neither. The primary action is therefore a LINK to `/checkout`, and
 * every figure shown here is the server's own — the browser never proposes an
 * amount.
 *
 * WHERE THE STATE COMES FROM: `useCart`, and nowhere else. There is one cart and
 * one provider; a second fetch would give the drawer and the page different
 * ideas of the same basket. `update` and `remove` already RE-READ on failure
 * rather than leaving a stale number on screen, which is exactly the error
 * handling the cart page relies on.
 *
 * WHY THE DIALOG MECHANICS ARE HAND-BUILT: the storefront has no overlay
 * primitive, and the dashboard's lives in a different app that `scope:web` may
 * not import from. Focus capture, the tab trap, Escape, the inert page and
 * focus restoration were written here first and now live in
 * `useModalDialog`, shared with the certificate viewer.
 */
export interface CartDrawerProps {
  readonly open: boolean;
  /** Called for Escape, the scrim, the close button and any link that navigates. */
  readonly onClose: () => void;
}

export function CartDrawer({ open, onClose }: CartDrawerProps) {
  const t = useTranslations("cart");
  const activeLocale = useLocale();
  const locale = isStorefrontLocale(activeLocale)
    ? activeLocale
    : DEFAULT_STOREFRONT_LOCALE;
  const { cart, update, remove, removePack, refresh } = useCart();
  useTrackCartOnce("view_cart", open, cart);
  const freeShippingThreshold = useFreeShippingThreshold(open);

  const titleId = useId();
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // `createPortal` needs a real `document`, and this component is rendered on
  // the server too (it lives in the header, which lives in the layout). One
  // mount flag is the whole SSR story: the drawer is never open during the
  // server render anyway.
  const [mounted, setMounted] = useState(false);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  /**
   * RE-READ ON OPEN, deliberately.
   *
   * `problems` and line prices are server-computed and can have moved since the
   * last mutation — in another tab, or because stock ran out while the page sat
   * open. Opening the drawer is the moment the customer looks at the basket, so
   * it is the moment to be sure. `refresh` is a no-op when this browser has no
   * cart token, so it costs an anonymous visitor nothing.
   */
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setReloading(true);
    void refresh().finally(() => {
      if (!cancelled) setReloading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, refresh]);

  // Focus capture and return, the Tab trap, Escape, the inert page behind and
  // the scroll lock — the mechanics every storefront dialog shares.
  useModalDialog({ open, mounted, onClose, overlayRef, panelRef });

  if (!mounted || !open) return null;

  const items = cart?.items ?? [];
  const rows = groupCartItems(items);
  const problems = cart?.problems ?? [];
  const blocked = isCheckoutBlocked(problems);
  const money = (amount: Minor): string =>
    cart ? formatMoney(amount, cart.totals.currency, locale) : "";

  return createPortal(
    <div ref={overlayRef} className="fixed inset-0 z-50 flex justify-end">
      {/* The scrim is decorative: it duplicates the close button and Escape, so
          announcing it would be a third way to say the same thing. Keyboard
          users are served by Escape, which is why this needs no key handler. */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="cart-drawer__scrim absolute inset-0 bg-ink/40"
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        // `w-full` with a `max-w`: at 400px this IS the page, which is the only
        // sensible shape for a panel on a phone.
        className="cart-drawer__panel relative flex h-full w-full max-w-md flex-col border-l border-line bg-paper shadow-2xl outline-none"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 id={titleId} className="text-lg font-semibold text-ink">
            {t("heading")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("close")}
            className="rounded border border-line px-3 py-1 text-sm text-muted transition hover:border-accent hover:text-ink"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5">
          {/* Announced, not just drawn: a customer who opened the drawer mid-sync
              gets told the figures are being refreshed rather than watching them
              change under them. Only shown when there is nothing to show — a
              known basket stays on screen while it re-reads. */}
          {reloading && cart === null && (
            <p role="status" className="py-10 text-center text-sm text-muted">
              {t("loading")}
            </p>
          )}

          {!reloading && items.length === 0 && (
            <div className="py-12 text-center">
              <p className="text-muted">{t("empty")}</p>
              <Link
                href="/products"
                onClick={onClose}
                className="mt-4 inline-block rounded bg-accent px-6 py-3 text-sm font-medium text-white hover:opacity-90"
              >
                {t("browse")}
              </Link>
            </div>
          )}

          {items.length > 0 && (
            <>
              {problems.length > 0 && cart && (
                <div className="pt-4">
                  <CartProblems
                    cart={cart}
                    problems={problems}
                    blocked={blocked}
                    compact
                  />
                </div>
              )}

              {cart?.promotion != null && <CartPromoStrip />}

              <ul className="divide-y divide-line">
                {rows.map((row) =>
                  row.kind === "item" ? (
                    <Fragment key={row.item.id}>
                      <li className="flex gap-3 py-4">
                        <CartLineThumb item={row.item} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-ink">
                            {row.item.name}
                          </p>
                          {row.item.variantName && (
                            <p className="truncate text-xs text-muted2">
                              {row.item.variantName}
                            </p>
                          )}
                          <div className="mt-2 flex items-center gap-2 text-sm">
                            <button
                              type="button"
                              aria-label={t("decrease")}
                              onClick={() =>
                                void update(
                                  row.item.id,
                                  Math.max(1, row.item.quantity - 1),
                                )
                              }
                              className="rounded border border-line px-2 text-ink hover:border-accent"
                            >
                              −
                            </button>
                            <span className="w-8 text-center text-ink">
                              {row.item.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label={t("increase")}
                              // Clamped to the API's per-line ceiling: sending 100 is
                              // a 400 the shopper would experience as a dead button.
                              onClick={() =>
                                void update(
                                  row.item.id,
                                  Math.min(
                                    MAX_LINE_QUANTITY,
                                    row.item.quantity + 1,
                                  ),
                                )
                              }
                              className="rounded border border-line px-2 text-ink hover:border-accent"
                            >
                              +
                            </button>
                            <button
                              type="button"
                              onClick={() => void remove(row.item.id)}
                              className="ml-2 text-muted2 hover:text-red-600"
                            >
                              {t("remove")}
                            </button>
                          </div>
                        </div>
                        <span className="font-figure text-sm text-ink">
                          {money(row.item.lineTotalGross)}
                        </span>
                      </li>
                      {row.item.freeQuantity > 0 && (
                        <FreeCartLine item={row.item} compact />
                      )}
                    </Fragment>
                  ) : (
                    // A PACK GROUP: every component line of one "add pack to
                    // cart" event, under one label and one "remove pack"
                    // action. NO PER-LINE quantity controls or remove button —
                    // the API refuses editing one line of a pack individually
                    // (`assertNotPackLine`), so offering that control here
                    // would only produce a 409 the shopper cannot explain.
                    <Fragment key={row.packInstanceId}>
                      <li className="py-4">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-xs font-medium uppercase tracking-wider text-muted2">
                            {t("pack.label")}
                          </span>
                          <button
                            type="button"
                            onClick={() => void removePack(row.packInstanceId)}
                            className="text-xs text-muted2 hover:text-red-600"
                          >
                            {t("pack.remove")}
                          </button>
                        </div>
                        <ul className="grid gap-3 rounded-[12px] border border-line p-3">
                          {row.items.map((item) => (
                            <li key={item.id} className="flex gap-3">
                              <CartLineThumb item={item} size={12} />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm text-ink">
                                  {item.name}
                                </p>
                                {item.variantName && (
                                  <p className="truncate text-xs text-muted2">
                                    {item.variantName}
                                  </p>
                                )}
                                <p className="mt-0.5 text-xs text-muted2">
                                  ×{item.quantity}
                                </p>
                              </div>
                              <span className="font-figure text-sm text-ink">
                                {money(item.lineTotalGross)}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <p className="mt-2 flex items-center justify-between text-sm">
                          <span className="text-muted2">{t("total")}</span>
                          <span className="font-figure text-ink">
                            {money(row.lineTotalGross)}
                          </span>
                        </p>
                      </li>
                      <FreeCartPack items={row.items} />
                    </Fragment>
                  ),
                )}
              </ul>
            </>
          )}
        </div>

        {items.length > 0 && (
          <div className="border-t border-line bg-surface px-5 py-4">
            <CartDiscountForm />

            {cart && (
              <div className="mt-4">
                <FreeShippingHint
                  totals={cart.totals}
                  threshold={freeShippingThreshold}
                  locale={locale}
                />
              </div>
            )}

            <div className="mt-4 flex items-center justify-between border-t border-line pt-4">
              <p className="text-sm text-muted">{t("total")}</p>
              <p className="font-figure text-xl text-ink">
                {cart && money(cart.totals.grandTotal)}
              </p>
            </div>

            {blocked ? (
              // A span with `aria-disabled`, never a "disabled" anchor: the
              // disabled attribute does nothing at all on an `<a>`, so the
              // customer would still reach a checkout the server is about to
              // refuse. No test id here on purpose — the cart page carries one
              // with that name and two elements answering to it, when the drawer
              // is opened ON `/cart`, is an ambiguous query waiting to happen.
              <span
                aria-disabled="true"
                className="mt-4 block cursor-not-allowed rounded bg-accent px-6 py-3 text-center text-sm font-medium text-white opacity-40"
              >
                {t("checkout")}
              </span>
            ) : (
              <Link
                href="/checkout"
                onClick={onClose}
                className="mt-4 block rounded bg-accent px-6 py-3 text-center text-sm font-medium text-white hover:opacity-90"
              >
                {t("checkout")}
              </Link>
            )}

            {/* The route, kept visible. The drawer is an enhancement over a page
                that still exists, and a customer who wants the full layout — or
                a URL to send someone — must be able to get there. */}
            <Link
              href="/cart"
              onClick={onClose}
              className="mt-3 block text-center text-xs text-muted2 underline hover:text-ink"
            >
              {t("viewFullCart")}
            </Link>

            <p className="mt-3 text-center text-xs text-muted2">
              {t("secureNote")}
            </p>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** One line's thumbnail — shared between a standalone row and a pack member row. */
function CartLineThumb({
  item,
  size = 16,
}: {
  readonly item: CartItem;
  readonly size?: 12 | 16;
}) {
  const box = size === 12 ? "h-12 w-12" : "h-16 w-16";
  return (
    <div
      className={`relative ${box} shrink-0 overflow-hidden rounded border border-line bg-surface`}
    >
      {item.imageUrl && (
        <Image
          src={item.imageUrl}
          alt={item.name}
          fill
          className="object-cover"
          sizes={size === 12 ? "48px" : "64px"}
        />
      )}
    </div>
  );
}
