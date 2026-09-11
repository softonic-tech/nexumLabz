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
 * WHY IT MOVED INTO THE BUY COLUMN. Add-ons used to live in a strip far below
 * the fold, each card carrying its own add-to-cart. That asked the shopper to
 * complete two separate purchases for one intent — and the second one after
 * scrolling past the description, which is where attention has already gone. The
 * accessory a peptide needs is a decision taken AT the point of buying it, so it
 * belongs beside the quantity and under the same button.
 *
 * GROUPED, BECAUSE THE CHOICE IS "WHICH KIND", NOT "WHICH ROW". Bacteriostatic
 * water in two volumes and syringes in two gauges are four products but two
 * decisions, and a flat list of four checkboxes hides that. Grouping is by the
 * add-on's own category — real catalogue structure rather than a second
 * taxonomy invented here — and anything uncategorised falls into one trailing
 * group rather than being dropped.
 *
 * SELECTION IS LIFTED. The panel owns it because the panel owns the button that
 * acts on it; this component renders the choice and reports changes. Holding it
 * here would put the state one level below the only thing that reads it.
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

  function chosenVariantId(product: PublicProduct): string | null {
    return selected.find((entry) => entry.productId === product.id)?.variantId ?? null;
  }

  /** The variant a row acts on: the chosen one, else the cheapest buyable. */
  function activeVariant(product: PublicProduct): PublicProductVariant | undefined {
    const variants = purchasableVariants(product);
    const chosen = chosenVariantId(product);
    if (chosen !== null) {
      const match = variants.find((variant) => variant.id === chosen);
      if (match !== undefined) return match;
    }
    return variants.find(isPurchasable) ?? variants.at(0);
  }

  function toggle(product: PublicProduct, variantId: string, checked: boolean): void {
    const without = selected.filter((entry) => entry.productId !== product.id);
    onChange(checked ? [...without, { productId: product.id, variantId }] : without);
  }

  function chooseVariant(product: PublicProduct, variantId: string): void {
    // Changing the size of an add-on that is NOT ticked must not tick it: the
    // shopper is comparing, not buying.
    if (chosenVariantId(product) === null) return;
    onChange(
      selected.map((entry) =>
        entry.productId === product.id ? { ...entry, variantId } : entry,
      ),
    );
  }

  return (
    <fieldset className="mt-6 border-t border-line pt-5" disabled={disabled}>
      <legend className="flex items-baseline gap-2 text-xs font-medium uppercase tracking-widest text-muted2">
        {t("addOnsPicker.heading")}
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
                const variant = activeVariant(product);
                if (variant === undefined) return null;

                const name = productName(product, locale);
                const checked = chosenVariantId(product) !== null;
                const variants = purchasableVariants(product);
                // WHENEVER THERE IS MORE THAN ONE, unlike the product's own
                // picker, which hides itself when no variant carries a label.
                // This is the only place an add-on is ever offered, so an
                // unlabelled multi-variant add-on with no picker would be a
                // silent default charging for a size nobody chose. An SKU is a
                // poor label; it is still a choice.
                const showPicker = variants.length > 1;

                return (
                  <li
                    key={product.id}
                    className={`rounded-[12px] border p-3 transition ${
                      checked ? "border-accent bg-accent/5" : "border-line bg-paper"
                    }`}
                  >
                    <label className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!isPurchasable(variant)}
                        onChange={(event) =>
                          toggle(product, variant.id, event.target.checked)
                        }
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                      />
                      <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <span className="text-sm text-ink">{name}</span>
                        <span className="font-mono text-sm text-ink">
                          {formatMoney(variant.price.gross, variant.price.currency, locale)}
                        </span>
                      </span>
                    </label>

                    {showPicker && (
                      <select
                        // Named per product: several rows would otherwise present
                        // controls a screen reader announces identically.
                        aria-label={t("addOns.variantLabel", { name })}
                        value={variant.id}
                        onChange={(event) => chooseVariant(product, event.target.value)}
                        className="mt-2 w-full rounded border border-line bg-paper px-2 py-1.5 text-sm text-ink"
                      >
                        {variants.map((option) => (
                          <option
                            key={option.id}
                            value={option.id}
                            disabled={!isPurchasable(option)}
                          >
                            {variantLabel(option, locale) ?? option.sku}
                          </option>
                        ))}
                      </select>
                    )}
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
