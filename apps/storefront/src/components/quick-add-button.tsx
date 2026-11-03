"use client";

import { useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { resolveUnitPrice, type Locale, type PublicProduct } from "@nexum/contracts";
import { formatMoney } from "@nexum/money";
import { MAX_LINE_QUANTITY, useCart } from "@/components/cart-provider";
import { useRouter } from "@/i18n/navigation";
import { defaultSelectedQuantity } from "@/components/price-tier-picker";
import { addToCartMessageKey } from "@/lib/cart/add-error";
import { isPurchasable, variantLabel, variantMedia } from "@/lib/catalog/view";

/**
 * Add-to-cart, straight from a listing card — no visit to the product page.
 *
 * A SIBLING OF THE CARD'S LINK, NOT A CHILD OF IT. `<button>` inside `<a>` is
 * invalid HTML and every click handler on it would need `preventDefault` and
 * `stopPropagation` to stop the surrounding anchor from also navigating. This
 * sits next to the link instead, absolutely positioned over the card, so a
 * click here is never a click on the anchor at all.
 *
 * ONE VARIANT, ONE CLICK, STRAIGHT TO CHECKOUT. For a single-variant product
 * there is nothing to ask, so the button adds it and navigates immediately —
 * exactly the "express checkout" the request describes. A multi-variant
 * product expands IN PLACE, over the card's own image, into the same
 * decision the product page's buy column asks (which size, how many), kept
 * deliberately smaller: no add-ons here, because a fast reorder from a grid
 * and a considered purchase on the product's own page are different jobs.
 */
interface QuickAddButtonProps {
  readonly product: PublicProduct;
  readonly locale: Locale;
}

type Status = "idle" | "picking" | "adding" | "added" | "error";

export function QuickAddButton({ product, locale }: QuickAddButtonProps) {
  const t = useTranslations("product");
  const tCart = useTranslations("cart");
  const { add, addPack } = useCart();
  // A PACK's single variant only holds the flat price and is never a cart
  // line — adding it directly skipped every component, their stock and the
  // price split (the API now refuses it). The card adds the whole pack.
  const isPack = product.kind === "PACK";
  const router = useRouter();

  const purchasable = product.variants.filter(isPurchasable);
  const labels = product.variants.map((variant) => variantLabel(variant, locale));
  const hasVariantChoice = product.variants.length > 1 && labels.some((label) => label !== null);
  // A single-SKU product still gets the picker when IT carries volume tiers:
  // silently adding "the best-value quantity" with no visible confirmation
  // would mean a customer who clicked once expecting one unit is charged for
  // five, with nothing on screen ever having said so.
  const hasQuantityChoice = purchasable.some((variant) => variant.priceTiers.length > 0);
  const showPicker = !isPack && (hasVariantChoice || hasQuantityChoice);

  const [status, setStatus] = useState<Status>("idle");
  const [selectedId, setSelectedId] = useState<string | null>(purchasable[0]?.id ?? null);
  const [quantity, setQuantity] = useState(1);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  // Nothing sellable at all: no button, exactly as the product page's own buy
  // column would still render one (disabled) but a GRID full of dead buttons
  // for out-of-stock items is a worse default than showing none here — the
  // card's own price/name still says the product exists.
  if (purchasable.length === 0) return null;

  const selected = product.variants.find((variant) => variant.id === selectedId);

  function openPicker(): void {
    if (!showPicker) {
      const only = purchasable[0];
      if (only === undefined) return;
      void handleAdd(only.id, 1);
      return;
    }
    // Re-seed the quantity from the CURRENTLY selected variant's own tiers
    // every time the picker opens, so switching products in a grid never
    // carries over a stale "5" from whichever card was opened before it.
    setQuantity(
      defaultSelectedQuantity(selected?.priceTiers ?? [], product.stackDiscountEnabled),
    );
    setStatus("picking");
  }

  function closePicker(): void {
    setStatus("idle");
    setErrorKey(null);
  }

  async function handleAdd(variantId: string, qty: number): Promise<void> {
    setStatus("adding");
    setErrorKey(null);
    try {
      if (isPack) {
        await addPack(product.id, qty);
      } else {
        await add(variantId, qty);
      }
      router.push("/checkout");
    } catch (error: unknown) {
      setStatus("error");
      setErrorKey(addToCartMessageKey(error));
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={openPicker}
        disabled={status === "adding"}
        // IN NORMAL FLOW, NOT ABSOLUTELY POSITIONED. `ProductCard` places this
        // element's wrapper at the end of a flex column, so it is a full-width
        // bar under the price rather than a circle floating over the image —
        // it still positions against the WHOLE CARD for the `role="dialog"`
        // picker below, which stays `absolute inset-0` regardless of where the
        // trigger itself sits.
        className="relative z-10 flex w-full items-center justify-center gap-2 border-t border-line bg-accent px-4 py-2.5 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-60"
      >
        <IconCartPlus />
        {t("addToCart")}
      </button>

      {/* `showPicker &&`: without it, the instant single-click path (no
          picker at all) would still flash this whole overlay open for the
          one render where `status` briefly reads "adding" before the
          redirect takes over. */}
      {showPicker && status !== "idle" && (
        <div
          role="dialog"
          aria-label={t("addToCart")}
          className="absolute inset-0 z-20 flex flex-col justify-end bg-paper/97 p-3"
        >
          <button
            type="button"
            aria-label={tCart("close")}
            onClick={closePicker}
            className="absolute end-2 top-2 flex h-7 w-7 items-center justify-center rounded-full text-muted2 transition hover:text-ink"
          >
            ×
          </button>

          {showPicker && (
            <div className="mb-2 flex flex-wrap gap-1.5" data-testid="quick-add-variants">
              {product.variants.map((variant, index) => {
                const label = labels[index] ?? variant.sku;
                const active = variant.id === selectedId;
                const thumb = variantMedia(product, variant);
                return (
                  <button
                    key={variant.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedId(variant.id);
                      setQuantity(
                        defaultSelectedQuantity(variant.priceTiers, product.stackDiscountEnabled),
                      );
                    }}
                    disabled={!isPurchasable(variant)}
                    className={`flex items-center gap-1 rounded-full border px-2 py-1 text-xs transition disabled:cursor-not-allowed disabled:opacity-40 ${
                      active
                        ? "border-accent bg-accent/10 text-accent"
                        : "border-line text-muted hover:border-ink hover:text-ink"
                    }`}
                  >
                    {thumb && (
                      <Image
                        src={thumb.url}
                        alt=""
                        width={16}
                        height={16}
                        className="h-4 w-4 shrink-0 rounded-full object-cover"
                      />
                    )}
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          {selected && (
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center rounded border border-line">
                <button
                  type="button"
                  aria-label={t("decrease")}
                  disabled={quantity <= 1}
                  onClick={() => setQuantity((current) => Math.max(1, current - 1))}
                  className="px-2 py-1 text-ink transition hover:text-accent disabled:opacity-40"
                >
                  −
                </button>
                <span className="w-8 text-center text-sm" data-testid="quick-add-quantity">
                  {quantity}
                </span>
                <button
                  type="button"
                  aria-label={t("increase")}
                  disabled={quantity >= MAX_LINE_QUANTITY}
                  onClick={() =>
                    setQuantity((current) => Math.min(MAX_LINE_QUANTITY, current + 1))
                  }
                  className="px-2 py-1 text-ink transition hover:text-accent disabled:opacity-40"
                >
                  +
                </button>
              </div>
              <span className="font-figure text-xs text-muted2">
                {formatMoney(
                  resolveUnitPrice(selected.price.gross, selected.priceTiers, quantity),
                  selected.price.currency,
                  locale,
                )}
              </span>
            </div>
          )}

          <button
            type="button"
            data-testid="quick-add-confirm"
            disabled={selected === undefined || !isPurchasable(selected) || status === "adding"}
            onClick={() => selected !== undefined && void handleAdd(selected.id, quantity)}
            className="w-full rounded bg-accent py-2 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-50"
          >
            {status === "adding" ? t("adding") : t("addSelected")}
          </button>

          {status === "error" && errorKey !== null && (
            <p role="alert" className="mt-1 text-center text-xs text-red-600">
              {t(errorKey)}
            </p>
          )}
        </div>
      )}
    </>
  );
}

function IconCartPlus() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-4 w-4"
    >
      <circle cx="9" cy="20" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="18" cy="20" r="1.4" fill="currentColor" stroke="none" />
      <path d="M2.5 3h2.4l2.1 12.2a2 2 0 0 0 2 1.65h8.6a2 2 0 0 0 1.96-1.6l1.44-7.4H6.1" />
      <path d="M15 5.5h4M17 3.5v4" />
    </svg>
  );
}
