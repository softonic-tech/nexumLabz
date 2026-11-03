"use client";

import { useTranslations } from "next-intl";
import type { Locale, PublicProduct, PublicProductVariant } from "@nexum/contracts";
import { formatMoney } from "@nexum/money";
import {
  categoryName,
  isPurchasable,
  productName,
  purchasableVariants,
  variantLabel,
} from "@/lib/catalog/view";

/**
 * The add-ons a shopper may bolt onto THIS purchase, chosen inside the buy
 * column and bought by the SAME button.
 *
 * EVERY VARIANT IS SHOWN, not collapsed into a `<select>`. An add-on that comes
 * free in one size and costs money in another is making an offer, and a
 * dropdown hides half of it: the shopper cannot see they are being given
 * something unless the free option is on screen next to the paid one. This is
 * the difference between "bacteriostatic water — 8,45 €" and "3 ml free, 10 ml
 * for 8,45 €", which are the same data and not the same page.
 *
 * GROUPED, BECAUSE THE CHOICE IS "WHICH KIND", NOT "WHICH ROW". Grouping is by
 * the add-on's own category — real catalogue structure rather than a second
 * taxonomy invented here — and anything uncategorised falls into one trailing
 * group rather than being dropped.
 *
 * A PRE-SELECTION IS A SUGGESTION. The host product may nominate a default
 * variant per add-on (`product.addOns[].defaultVariantId`); it arrives ticked
 * and the shopper may decline it, which is why a multi-variant add-on carries an
 * explicit "no thanks" option rather than relying on them finding a way to
 * untick a radio. Nothing here can put a line in the basket that cannot be
 * taken out again.
 *
 * SELECTION IS LIFTED. The panel owns it because the panel owns the button that
 * acts on it; this component renders the choice and reports changes.
 */

/** One chosen add-on: which product, and which of its variants. */
export interface AddOnSelection {
  readonly productId: string;
  readonly variantId: string;
}

interface ProductAddOnsFieldProps {
  /** Already filtered to purchasable products and capped by `fetchAddOns`. */
  readonly addOns: readonly PublicProduct[];
  /**
   * Active locale as a PROP, not `useLocale()` — the names, the option labels
   * and the money format must resolve to the locale the server rendered the
   * surrounding column in.
   */
  readonly locale: Locale;
  readonly selected: readonly AddOnSelection[];
  readonly onChange: (next: readonly AddOnSelection[]) => void;
  /** Frozen while an add is in flight, so the basket cannot change mid-request. */
  readonly disabled?: boolean;
}

interface AddOnGroup {
  readonly key: string;
  readonly label: string;
  readonly items: readonly PublicProduct[];
}

export function ProductAddOnsField({
  addOns,
  locale,
  selected,
  onChange,
  disabled = false,
}: ProductAddOnsFieldProps) {
  const t = useTranslations("product");

  // Nothing to offer is not an empty state: a heading over an empty box reads as
  // a failure on a page that is otherwise complete.
  if (addOns.length === 0) return null;

  const groups = groupByCategory(addOns, locale, t("addOnsPicker.otherGroup"));

  /** The variant currently chosen for this add-on, or null for "not included". */
  function chosenVariantId(product: PublicProduct): string | null {
    return selected.find((entry) => entry.productId === product.id)?.variantId ?? null;
  }

  /** Replace this add-on's entry, or drop it when `variantId` is null. */
  function choose(product: PublicProduct, variantId: string | null): void {
    const without = selected.filter((entry) => entry.productId !== product.id);
    onChange(variantId === null ? without : [...without, { productId: product.id, variantId }]);
  }

  /** A price, or the word for nothing. `formatMoney(0)` would read "0,00 €". */
  function priceLabel(variant: PublicProductVariant): string {
    return variant.price.gross === 0
      ? t("addOnsPicker.free")
      : formatMoney(variant.price.gross, variant.price.currency, locale);
  }

  return (
    <fieldset className="mt-6 border-t border-line pt-5" disabled={disabled}>
      <legend className="flex items-baseline gap-2 text-xs font-medium uppercase tracking-widest text-muted2">
        <span>{t("addOnsPicker.heading")}</span>
        <span className="font-normal normal-case tracking-normal text-muted2">
          {t("addOnsPicker.optional")}
        </span>
      </legend>

      <div className="mt-3 grid gap-4">
        {groups.map((group) => (
          <div key={group.key}>
            {/* The group name is rendered only when there is more than one, so a
                single-kind offer is not dressed up as a taxonomy. */}
            {groups.length > 1 && (
              <p className="text-[11px] font-medium uppercase tracking-wider text-muted2">
                {group.label}
              </p>
            )}
            <ul className="mt-2 grid gap-2">
              {group.items.map((product) => {
                const variants = purchasableVariants(product);
                const first = variants.at(0);
                if (first === undefined) return null;

                const name = productName(product, locale);
                const chosen = chosenVariantId(product);

                // ONE VARIANT IS A CHECKBOX. A radio pair of "yes" and "no
                // thanks" for a single option is a checkbox wearing two controls.
                if (variants.length === 1) {
                  return (
                    <li
                      key={product.id}
                      className={`rounded-[12px] border p-3 transition ${
                        chosen !== null ? "border-accent bg-accent/5" : "border-line bg-paper"
                      }`}
                    >
                      <label className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={chosen !== null}
                          disabled={!isPurchasable(first)}
                          onChange={(event) =>
                            choose(product, event.target.checked ? first.id : null)
                          }
                          className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                        />
                        <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                          <span className="text-sm text-ink">{name}</span>
                          <span
                            className={`font-figure text-sm ${
                              first.price.gross === 0 ? "text-accent" : "text-ink"
                            }`}
                          >
                            {priceLabel(first)}
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                }

                // SEVERAL VARIANTS ARE A RADIO GROUP, every one of them on
                // screen, plus an explicit way to decline — which a pre-selected
                // add-on needs, because there is no other way to untick a radio.
                return (
                  <li
                    key={product.id}
                    className={`rounded-[12px] border p-3 transition ${
                      chosen !== null ? "border-accent bg-accent/5" : "border-line bg-paper"
                    }`}
                  >
                    <fieldset>
                      <legend className="text-sm text-ink">{name}</legend>
                      <div className="mt-2 grid gap-1">
                        {variants.map((variant) => (
                          <label
                            key={variant.id}
                            className="flex items-baseline justify-between gap-3 text-sm"
                          >
                            <span className="flex items-baseline gap-2">
                              <input
                                type="radio"
                                name={`add-on-${product.id}`}
                                checked={chosen === variant.id}
                                disabled={!isPurchasable(variant)}
                                onChange={() => choose(product, variant.id)}
                                className="h-3.5 w-3.5 accent-[var(--color-accent)]"
                              />
                              <span className={isPurchasable(variant) ? "text-ink" : "text-muted2"}>
                                {variantLabel(variant, locale) ?? variant.sku}
                              </span>
                            </span>
                            <span
                              className={`font-figure ${
                                variant.price.gross === 0 ? "text-accent" : "text-muted"
                              }`}
                            >
                              {priceLabel(variant)}
                            </span>
                          </label>
                        ))}
                        <label className="flex items-baseline gap-2 text-sm">
                          <input
                            type="radio"
                            name={`add-on-${product.id}`}
                            checked={chosen === null}
                            onChange={() => choose(product, null)}
                            className="h-3.5 w-3.5 accent-[var(--color-accent)]"
                          />
                          <span className="text-muted2">{t("addOnsPicker.none")}</span>
                        </label>
                      </div>
                    </fieldset>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * The add-on selections a product page ARRIVES with.
 *
 * IT LIVES HERE, beside the component that renders them, rather than in the
 * panel that holds the state — the rule "a default only counts if you could
 * actually buy it" belongs with the rule that decides what a row may offer.
 *
 * A DEFAULT IS DROPPED WHEN ITS VARIANT IS NOT PURCHASABLE. The API returns the
 * operator's stored choice without checking today's stock, deliberately: that
 * check would cost a join per add-on on every catalogue read, and the admin
 * needs the raw value anyway. Here the add-on products are already loaded in
 * full, so it costs nothing — and pre-ticking a sold-out freebie would promise
 * something the add button then refuses.
 */
export function defaultAddOnSelection(
  product: PublicProduct,
  addOns: readonly PublicProduct[],
): readonly AddOnSelection[] {
  return product.addOns.flatMap((ref) => {
    const defaultVariantId = ref.defaultVariantId;
    if (defaultVariantId === null) return [];

    const offered = addOns.find((candidate) => candidate.id === ref.id);
    if (offered === undefined) return [];

    const variant = offered.variants.find((row) => row.id === defaultVariantId);
    if (variant === undefined || !isPurchasable(variant)) return [];

    return [{ productId: ref.id, variantId: variant.id }];
  });
}

/**
 * How many of a chosen add-on go in the basket alongside `vialQuantity` of the
 * host product.
 *
 * A FREE add-on comes once PER VIAL — the bacteriostatic water is "one with each
 * vial", so the 3-vial promo carries three (client report, 2026-11-03: it carried
 * one). It is capped at the add-on's own stock unless it can be backordered,
 * because asking for more than exists would make the cart refuse the line and
 * the shopper would see the whole add fail over a freebie. A PAID add-on stays
 * at one: a shopper who ticks "alcohol wipes" did not ask for a box per vial.
 */
export function addOnQuantity(
  addOns: readonly PublicProduct[],
  entry: AddOnSelection,
  vialQuantity: number,
): number {
  const variant = addOns
    .find((product) => product.id === entry.productId)
    ?.variants.find((row) => row.id === entry.variantId);
  if (variant === undefined || variant.price.gross !== 0) return 1;
  if (variant.inventory.allowBackorder) return vialQuantity;
  return Math.max(1, Math.min(vialQuantity, variant.inventory.available));
}

/**
 * Add-ons bucketed by their FIRST category, in first-appearance order.
 *
 * First-appearance rather than alphabetical, because `fetchAddOns` already
 * hands them over in the operator's own `sortOrder` — re-sorting here would
 * silently discard an arrangement someone chose. A product with no category
 * lands in one trailing group rather than vanishing.
 */
function groupByCategory(
  addOns: readonly PublicProduct[],
  locale: Locale,
  otherLabel: string,
): readonly AddOnGroup[] {
  const order: string[] = [];
  const buckets = new Map<string, { label: string; items: PublicProduct[] }>();

  for (const product of addOns) {
    const category = product.categories.at(0);
    const key = category?.slug ?? "__other";
    const label = category === undefined ? otherLabel : categoryName(category, locale);

    const bucket = buckets.get(key);
    if (bucket === undefined) {
      buckets.set(key, { label, items: [product] });
      order.push(key);
    } else {
      bucket.items.push(product);
    }
  }

  return order.flatMap((key) => {
    const bucket = buckets.get(key);
    return bucket === undefined ? [] : [{ key, label: bucket.label, items: bucket.items }];
  });
}
