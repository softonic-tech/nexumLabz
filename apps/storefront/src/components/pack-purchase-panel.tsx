"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { Locale, Promotion, PublicPackComponent, PublicProduct } from "@nexum/contracts";
import { formatMoney, multiply } from "@nexum/money";

import { MAX_PACK_QUANTITY, useCart } from "@/components/cart-provider";
import {
  defaultAddOnSelection,
  ProductAddOnsField,
  type AddOnSelection,
} from "@/components/product-add-ons-field";
import { isApiError } from "@/lib/api";
import { trackProductView } from "@/lib/analytics/trackers";
import { useRouter } from "@/i18n/navigation";
import { addToCartMessageKey } from "@/lib/cart/add-error";
import { isPurchasable, productName } from "@/lib/catalog/view";
import { PromoProductNotice } from "@/components/promo";

/**
 * THE PACK BUY COLUMN: a genuinely separate, smaller sibling of
 * `ProductPurchasePanel`, not a branch inside it.
 *
 * NO VARIANT PICKER, EVER. A pack carries exactly one variant — the one whose
 * `priceGross` IS the flat admin-typed pack price — and that variant is never
 * itself added to a cart (see `ProductPackComponent`'s doc comment on the API
 * side). "Add pack to cart" always calls `addPack(product.id, quantity)`,
 * never a variant id, which is the one thing that makes this component simpler
 * than the one it sits beside rather than a fork of it.
 *
 * ADD-ONS ARE STILL POSSIBLE — a pack is an ordinary Product with its own
 * `addOns` edges (independent of `packComponents` end to end, see
 * `ProductPackComponent`'s schema comment), so "would you also like a shaker
 * with this pack?" works exactly as it does for a SIMPLE product. Mirrors
 * `ProductPurchasePanel`'s own `addOnSelection` state and sequential-add
 * pattern rather than sharing code with it, since everything else about the
 * two panels (variant selection, volume tiers) differs completely.
 *
 * SAME ERROR-CODE MAPPING AS EVERY OTHER ADD-TO-CART FLOW. `addToCartMessageKey`
 * is shared, not duplicated: `CartService.addPack` fails through the same
 * closed set of codes (`NOT_FOUND`, `CONFLICT`, ...) an ordinary add already
 * does, so a second map here would be a second place for a new code to be
 * forgotten.
 */
interface PackPurchasePanelProps {
  readonly locale: Locale;
  /** The PACK product itself — its own (never-sold) variant carries the flat price. */
  readonly product: PublicProduct;
  /** The add-ons THIS pack's page offers — empty for the overwhelming majority of packs. */
  readonly addOns?: readonly PublicProduct[];
  /**
   * The pack's resolved components (the same list `PackContents` renders).
   * Used ONLY to name a component the API reports short, in this page's
   * locale; empty degrades that message to the generic sold-out sentence.
   */
  readonly components?: readonly PublicPackComponent[];
  /** The promotion running now; its notice sits under the price. */
  readonly promotion?: Promotion | null;
}

/** A component the API reported short, named from this page's own data. */
interface ShortComponent {
  readonly name: string;
  readonly count: number;
}

type Status = "idle" | "adding" | "added" | "error";

export function PackPurchasePanel({
  locale,
  product,
  addOns = [],
  components = [],
  promotion = null,
}: PackPurchasePanelProps) {
  const t = useTranslations("product");
  const { addPack, add } = useCart();
  const router = useRouter();

  // view_item, under the pack's own SKU — once per pack page.
  useEffect(() => {
    trackProductView(product, locale);
  }, [product, locale]);

  const [quantity, setQuantity] = useState(1);
  // Same reasoning `ProductPurchasePanel` gives for its own identical state:
  // pre-selected from the host's own sticky edges, computed once since these
  // are server props that do not change under this panel.
  const [addOnSelection, setAddOnSelection] = useState<readonly AddOnSelection[]>(() =>
    defaultAddOnSelection(product, addOns),
  );
  const [status, setStatus] = useState<Status>("idle");
  const [errorKey, setErrorKey] = useState<string | null>(null);
  // Set only when the PACK was added and an add-on after it failed — a
  // different sentence, because the basket now holds the pack.
  const [failedAddOnName, setFailedAddOnName] = useState<string | null>(null);
  // Set only when the API named the component that ran short AND this page
  // can name it too — otherwise the generic `errorKey` sentence stands.
  const [shortComponent, setShortComponent] = useState<ShortComponent | null>(null);

  const variant = product.variants.at(0);
  if (variant === undefined) return null;

  // THE COMPONENT-DERIVED FIGURE. The API publishes a pack's stock on its
  // variant as min over components of floor(available / quantity per pack) —
  // the same check `addPack` runs — so "can this be bought" here agrees with
  // the cart instead of with the pack variant's own, never-checked row.
  const soldOut = !isPurchasable(variant);

  const currency = variant.price.currency;
  const lineTotal = multiply(variant.price.gross, quantity);

  async function handleAdd(): Promise<void> {
    setStatus("adding");
    setErrorKey(null);
    setFailedAddOnName(null);
    setShortComponent(null);
    try {
      // SEQUENTIAL, AND THE PACK FIRST — same reasoning
      // `ProductPurchasePanel.handleAdd` gives for its own identical order: a
      // failure part-way leaves the basket holding the thing the shopper came
      // for rather than only its accessories.
      await addPack(product.id, quantity);
    } catch (error: unknown) {
      setStatus("error");
      setErrorKey(addToCartMessageKey(error));
      setShortComponent(shortComponentOf(error, components, locale));
      return;
    }

    // THE PACK IS IN THE BASKET from here on, and the cart state already
    // shows it (`addPack` replaced it with the API's response). An add-on
    // failing now must say so, not claim nothing was added.
    for (const entry of addOnSelection) {
      try {
        await add(entry.variantId, 1);
      } catch {
        const addOn = addOns.find((candidate) => candidate.id === entry.productId);
        setStatus("error");
        setFailedAddOnName(addOn === undefined ? "" : productName(addOn, locale));
        setErrorKey("pack.addOnFailed");
        return;
      }
    }
    // Straight to checkout, like the listing cards' quick add (client request, November 2026).
    setStatus("added");
    router.push("/checkout");
  }

  return (
    <div>
      <p data-testid="selected-price" className="mt-3 font-figure text-3xl text-ink">
        {formatMoney(variant.price.gross, currency, locale)}
      </p>
      {promotion !== null && <PromoProductNotice />}

      <ProductAddOnsField
        addOns={addOns}
        locale={locale}
        selected={addOnSelection}
        onChange={setAddOnSelection}
        disabled={status === "adding"}
      />

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <div className="flex items-center rounded border border-line">
          <button
            type="button"
            aria-label={t("pack.decrease")}
            disabled={quantity <= 1}
            onClick={() => setQuantity((current) => Math.max(1, current - 1))}
            className="px-3 py-3 text-ink transition hover:text-accent disabled:opacity-40"
          >
            −
          </button>
          <input
            type="number"
            min={1}
            max={MAX_PACK_QUANTITY}
            value={quantity}
            aria-label={t("pack.quantity")}
            onChange={(event) => setQuantity(clampQuantity(event.target.value))}
            className="w-14 border-x border-line bg-paper py-3 text-center text-ink"
          />
          <button
            type="button"
            aria-label={t("pack.increase")}
            disabled={quantity >= MAX_PACK_QUANTITY}
            onClick={() =>
              setQuantity((current) => Math.min(MAX_PACK_QUANTITY, current + 1))
            }
            className="px-3 py-3 text-ink transition hover:text-accent disabled:opacity-40"
          >
            +
          </button>
        </div>

        <button
          type="button"
          data-testid="add-pack-to-cart"
          onClick={() => void handleAdd()}
          disabled={soldOut || status === "adding"}
          className="rounded bg-accent px-6 py-3 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-50"
        >
          {soldOut
            ? t("soldOut")
            : status === "adding"
              ? t("pack.adding")
              : status === "added"
                ? t("pack.added")
                : t("pack.addToCart")}
        </button>
      </div>

      {quantity > 1 && (
        <p className="mt-2 text-sm text-muted">
          {t("pack.lineTotal")}{" "}
          <span data-testid="line-total" className="font-figure text-ink">
            {formatMoney(lineTotal, currency, locale)}
          </span>
        </p>
      )}

      {status === "error" && errorKey !== null && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {shortComponent !== null
            ? t("pack.componentShort", { name: shortComponent.name, count: shortComponent.count })
            : failedAddOnName === null
              ? t(errorKey)
              : t(errorKey, { name: failedAddOnName })}
        </p>
      )}
    </div>
  );
}

/**
 * WHICH component ran short, named for this shopper.
 *
 * Reads the API's STRUCTURED `shortage` (an id and a count, already parsed
 * through the contract) — never its English `message`. The name comes from
 * this page's own resolved components via `productName`, so it follows the
 * page's locale and fallback chain. A variant this page cannot find (the
 * components failed to load, or the recipe changed under it) yields `null`,
 * and the generic sold-out sentence is shown instead of a guess.
 */
function shortComponentOf(
  error: unknown,
  components: readonly PublicPackComponent[],
  locale: Locale,
): ShortComponent | null {
  if (!isApiError(error) || error.code !== "OUT_OF_STOCK" || error.shortage === null) {
    return null;
  }
  const { variantId, availableQuantity } = error.shortage;
  const component = components.find((entry) => entry.variantId === variantId);
  return component === undefined
    ? null
    : { name: productName(component.product, locale), count: availableQuantity };
}

/** Clamped to the API's per-pack ceiling AND its floor: posting 0 is a 400. */
function clampQuantity(raw: string): number {
  return Math.min(MAX_PACK_QUANTITY, Math.max(1, parseInt(raw, 10) || 1));
}
