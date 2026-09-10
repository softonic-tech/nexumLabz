"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { Locale, PublicProduct } from "@nexum/contracts";
import { formatMoney } from "@nexum/money";
import { AddToCart } from "@/components/add-to-cart";
import { Link } from "@/i18n/navigation";
import { isPurchasable, productName, purchasableVariants, variantLabel } from "@/lib/catalog/view";

/**
 * ONE add-on, addable without leaving the page.
 *
 * A CLIENT COMPONENT for one reason: choosing between an add-on's variants is
 * state. Everything else about the strip — the section, the heading, the order —
 * is server-rendered around it.
 *
 * THE SELLABLE UNIT IS THE VARIANT, here exactly as on the detail page: the cart
 * API takes a variant UUID, so an add-on with three sizes has three prices and
 * no single thing to add. It gets a real picker; a hidden default would charge
 * for a size the shopper never chose.
 *
 * A `<select>` RATHER THAN THE DETAIL PAGE'S TOGGLE BUTTONS. The picker there is
 * the page's primary interaction and deserves the room; here it sits inside a
 * card in a row of cards, where three or four button rows would out-shout the
 * product being sold. The native control also collapses to the platform picker
 * on a phone, which is where a one-handed add-on tap happens.
 */
interface AddOnCardProps {
  readonly product: PublicProduct;
  /**
   * Active locale as a PROP, not `useLocale()`: the name, the option labels and
   * the money format must all resolve to the same locale the server rendered
   * the surrounding section in.
   */
  readonly locale: Locale;
}

export function AddOnCard({ product, locale }: AddOnCardProps) {
  const t = useTranslations("product");
  const variants = purchasableVariants(product);
  const [selectedId, setSelectedId] = useState<string | null>(
    () => (variants.find(isPurchasable) ?? variants.at(0))?.id ?? null,
  );

  const selected = variants.find((variant) => variant.id === selectedId) ?? variants.at(0);
  // Unreachable through `fetchAddOns`, which drops a product with nothing
  // purchasable behind it. Rendering null rather than asserting keeps a future
  // caller that skips that filter from crashing the page that sells.
  if (selected === undefined) return null;

  const name = productName(product, locale);

  // WHENEVER THERE IS MORE THAN ONE, unlike `ProductPurchasePanel` — which hides
  // its picker when no variant carries a label, because raw SKUs read as noise
  // beside a product's own heading. Here the alternative is worse: the card is
  // the only place this product is ever offered, so an unlabelled multi-variant
  // add-on with no picker is a silent default. An SKU is a poor label; it is
  // still a choice.
  const showPicker = variants.length > 1;

  return (
    <li className="flex flex-col rounded-[14px] border border-line bg-paper p-4">
      <h3 className="text-sm font-medium text-ink">
        <Link href={`/products/${product.slug}`} className="hover:text-accent">
          {name}
        </Link>
      </h3>
      <p className="mt-1 font-mono text-sm text-ink">
        {formatMoney(selected.price.gross, selected.price.currency, locale)}
      </p>

      {showPicker && (
        <select
          // Named per product, not "Option": four cards in a row would otherwise
          // present four controls a screen reader announces identically.
          aria-label={t("addOns.variantLabel", { name })}
          value={selected.id}
          onChange={(event) => setSelectedId(event.target.value)}
          className="mt-3 rounded border border-line bg-paper px-2 py-1.5 text-sm text-ink"
        >
          {variants.map((variant) => (
            <option key={variant.id} value={variant.id} disabled={!isPurchasable(variant)}>
              {variantLabel(variant, locale) ?? variant.sku}
            </option>
          ))}
        </select>
      )}

      <div className="mt-3">
        {/* The SAME add path as the detail page, keyed on the variant so a change
            of size resets the quantity and clears any error left over from the
            SKU that is no longer on screen. */}
        <AddToCart key={selected.id} variantId={selected.id} disabled={!isPurchasable(selected)} />
      </div>
    </li>
  );
}
