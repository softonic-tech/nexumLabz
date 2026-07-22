"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { Locale, PublicProductVariant } from "@nexum/contracts";
import { formatMoney } from "@nexum/money";
import { AddToCart } from "@/components/add-to-cart";
import { isPurchasable, variantLabel } from "@/lib/catalog/view";

/**
 * Price, stock and the buy button for ONE chosen variant.
 *
 * WHY THIS EXISTS. The detail page previously rendered the first purchasable
 * variant and nothing else, so a product with three sizes had two SKUs that no
 * customer could ever reach — not a missing feature so much as silently
 * unsellable inventory. The variant is the sellable unit; choosing one is
 * therefore the page's primary interaction and it is stateful, which is why this
 * slice is a client component and the page around it stays a server component.
 *
 * A SINGLE-VARIANT PRODUCT SHOWS NO PICKER. `variant.name` is `null` in the
 * contract precisely to say "there is nothing to choose between here", and
 * rendering one radio button labelled with the product's own name is worse than
 * rendering none.
 */
interface ProductPurchasePanelProps {
  /** Active variants, already ordered — see `purchasableVariants`. */
  variants: readonly PublicProductVariant[];
  locale: Locale;
}

/** Below this many units we say so; above it we say nothing rather than a number. */
const LOW_STOCK_THRESHOLD = 5;

export function ProductPurchasePanel({ variants, locale }: ProductPurchasePanelProps) {
  const t = useTranslations("product");

  // The default selection is the first variant a shopper could actually buy, so
  // landing on the page with the top SKU sold out does not present a dead button.
  const [selectedId, setSelectedId] = useState<string | null>(
    () => (variants.find(isPurchasable) ?? variants.at(0))?.id ?? null,
  );

  const selected = variants.find((variant) => variant.id === selectedId) ?? variants.at(0);
  if (selected === undefined) return null;

  // A picker is worth rendering only when at least one variant is actually
  // labelled; unlabelled multi-variant data would otherwise produce buttons
  // captioned with raw SKUs.
  const labels = variants.map((variant) => variantLabel(variant, locale));
  const showPicker = variants.length > 1 && labels.some((label) => label !== null);

  const buyable = isPurchasable(selected);
  const stockLabel = stockLabelKey(selected);

  return (
    <div>
      <p className="mt-4 font-mono text-3xl text-ink">
        {formatMoney(selected.price.gross, selected.price.currency, locale)}
      </p>
      {selected.price.compareAtGross !== null &&
        selected.price.compareAtGross > selected.price.gross && (
          <p className="mt-1 font-mono text-sm text-muted2 line-through">
            {formatMoney(selected.price.compareAtGross, selected.price.currency, locale)}
          </p>
        )}

      {showPicker && (
        <fieldset className="mt-6">
          <legend className="text-xs font-medium uppercase tracking-widest text-muted2">
            {t("variantHeading")}
          </legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {variants.map((variant, index) => {
              const label = labels[index] ?? variant.sku;
              const active = variant.id === selected.id;
              return (
                <button
                  key={variant.id}
                  type="button"
                  // `aria-pressed` rather than a radio group: these are toggle
                  // buttons visually, and a screen reader should hear the state
                  // the sighted user sees.
                  aria-pressed={active}
                  onClick={() => setSelectedId(variant.id)}
                  disabled={!isPurchasable(variant)}
                  className={`rounded-full border px-4 py-1.5 text-sm transition disabled:cursor-not-allowed disabled:opacity-40 ${
                    active
                      ? "border-accent bg-accent/10 text-accent"
                      : "border-line text-muted hover:border-ink hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      <p className="mt-4 font-mono text-xs uppercase tracking-widest text-muted2">
        {t("refLabel")} {selected.sku} · {t(stockLabel)}
      </p>

      <div className="mt-6">
        {/* Keyed on the variant so switching selection resets the quantity input
            and any error alert — an "out of stock" message left standing next to
            a different SKU is a lie about the SKU on screen. */}
        <AddToCart key={selected.id} variantId={selected.id} disabled={!buyable} />
      </div>
    </div>
  );
}

/** Which stock message the chosen variant deserves. */
function stockLabelKey(variant: PublicProductVariant): "soldOut" | "backorder" | "lowStock" | "inStock" {
  if (variant.inventory.available > 0) {
    return variant.inventory.available < LOW_STOCK_THRESHOLD ? "lowStock" : "inStock";
  }
  return variant.inventory.allowBackorder ? "backorder" : "soldOut";
}
