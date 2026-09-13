"use client";

import { useTranslations } from "next-intl";
import type { CurrencyCode, Locale, Minor, PriceTier } from "@nexum/contracts";
import { formatMoney, multiply } from "@nexum/money";

/**
 * Volume pricing, as tiles the shopper picks a quantity from directly.
 *
 * THE FIGURES HERE ARE THE FIGURES CHARGED. Every tile's unit price comes from
 * the same `priceTiers` the cart resolves against through `resolveUnitPrice`
 * in `@nexum/contracts` — one implementation, imported by both sides. A second
 * "which tier applies" rule computed for display is exactly how a page
 * advertises 49,49 € and a checkout takes 54,99 €.
 *
 * CLICKING A TILE SETS THE QUANTITY. This used to be a read-only table with a
 * separate stepper doing the actual selecting; the tiles ARE the selector now,
 * so `onSelectQuantity` is not an afterthought callback, it is the point.
 *
 * THE ACTIVE TILE IS MARKED, so the row for the CURRENT quantity — whether
 * reached by a tile click or the stepper below it — is live feedback rather
 * than a static price list.
 *
 * SORTED HERE, NOT ASSUMED. `priceTiers` is documented as order-independent —
 * the resolver says so explicitly — so tiles rendered in array order would be
 * correct only for whoever happened to insert them ascending.
 */
interface PriceTierPickerProps {
  /** The variant's own price: the quantity-1 tile, and the baseline for savings. */
  readonly basePriceGross: Minor;
  readonly tiers: readonly PriceTier[];
  readonly currency: CurrencyCode;
  readonly locale: Locale;
  /** The quantity currently selected, so the applicable tile can be marked. */
  readonly quantity: number;
  /** Fired with a tile's quantity when it is clicked. */
  readonly onSelectQuantity: (quantity: number) => void;
}

interface TierTile {
  readonly quantity: number;
  readonly unit: Minor;
  readonly total: Minor;
  /** What `quantity` units would have cost at the base unit price. */
  readonly compareAtTotal: Minor;
  /** Whole percent off the base unit price; 0 on the base tile itself. */
  readonly savingPercent: number;
}

export function PriceTierPicker({
  basePriceGross,
  tiers,
  currency,
  locale,
  quantity,
  onSelectQuantity,
}: PriceTierPickerProps) {
  const t = useTranslations("product");

  // No tiers is the overwhelming majority of products, and a "stock up and
  // save" section is a promise the product does not make.
  if (tiers.length === 0) return null;

  const tiles = buildTiles(basePriceGross, tiers);
  // The tile the current quantity actually lands on — the same "highest
  // threshold reached" rule the resolver applies, which is why it is derived
  // from the tiles rather than recomputed against the tiers.
  const activeQuantity = tiles.reduce(
    (best, tile) => (tile.quantity <= quantity ? tile.quantity : best),
    1,
  );
  const bestValueQuantity = tiles[tiles.length - 1]?.quantity;

  return (
    <fieldset className="mt-6 border-t border-line pt-5">
      <legend className="flex flex-wrap items-baseline gap-x-2 text-xs font-medium uppercase tracking-widest text-muted2">
        <span>{t("tiers.stockUpHeading")}</span>
        <span className="normal-case tracking-normal text-muted2/80">
          {t("tiers.stockUpHint")}
        </span>
      </legend>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {tiles.map((tile) => {
          const active = tile.quantity === activeQuantity;
          const isBestValue = tile.quantity === bestValueQuantity;
          return (
            <div key={tile.quantity} className="relative">
              {isBestValue && (
                <span className="absolute -top-2.5 start-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-white">
                  {t("tiers.bestValue")}
                </span>
              )}
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onSelectQuantity(tile.quantity)}
                className={`flex w-full flex-col items-center gap-1 rounded-lg border px-2 py-3 text-center transition ${
                  active
                    ? "border-accent bg-accent/5"
                    : "border-line hover:border-ink"
                } ${isBestValue ? "border-ink" : ""}`}
              >
                <span
                  className={`text-sm font-medium ${active ? "text-accent" : "text-ink"}`}
                >
                  {t("tiers.units", { count: tile.quantity })}
                </span>
                {tile.savingPercent > 0 && (
                  <span className="font-mono text-xs text-muted2 line-through">
                    {formatMoney(tile.compareAtTotal, currency, locale)}
                  </span>
                )}
                <span className="font-mono text-base font-semibold text-ink">
                  {formatMoney(tile.total, currency, locale)}
                </span>
                <span className="font-mono text-[11px] text-muted2">
                  {formatMoney(tile.unit, currency, locale)} / {t("tiers.perUnit")}
                </span>
                {tile.savingPercent > 0 && (
                  <span className="mt-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                    {t("tiers.savingBadge", { percent: tile.savingPercent })}
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * The highest tier's `minQuantity` — the default the buy column should select
 * on load, per the client's request that the best-value option starts ticked
 * rather than the smallest one. `undefined` when the variant has no tiers, so
 * a caller falls back to 1 unchanged.
 */
export function bestValueQuantity(tiers: readonly PriceTier[]): number | undefined {
  if (tiers.length === 0) return undefined;
  return Math.max(...tiers.map((tier) => tier.minQuantity));
}

/**
 * The base tile plus one tile per tier, ascending.
 *
 * The saving is computed against the BASE unit price, not against the
 * previous tile: "−30 %" has to mean "against what one unit costs", which is
 * the only baseline a shopper can check against the headline price.
 */
function buildTiles(basePriceGross: Minor, tiers: readonly PriceTier[]): readonly TierTile[] {
  const sorted = [...tiers].sort((a, b) => a.minQuantity - b.minQuantity);

  const tiles: TierTile[] = [
    {
      quantity: 1,
      unit: basePriceGross,
      total: basePriceGross,
      compareAtTotal: basePriceGross,
      savingPercent: 0,
    },
  ];

  for (const tier of sorted) {
    tiles.push({
      quantity: tier.minQuantity,
      unit: tier.unitPriceGross,
      total: multiply(tier.unitPriceGross, tier.minQuantity),
      compareAtTotal: multiply(basePriceGross, tier.minQuantity),
      // A zero base would make this a division by zero; a free product has no
      // discount to state, so it reports none rather than NaN or Infinity.
      savingPercent:
        basePriceGross === 0
          ? 0
          : Math.round((1 - tier.unitPriceGross / basePriceGross) * 100),
    });
  }

  return tiles;
}
