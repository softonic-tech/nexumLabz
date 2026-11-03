"use client";

import { useTranslations } from "next-intl";
import {
  STACK_DISCOUNT_BEST_PRICE_QUANTITY,
  type CurrencyCode,
  type Locale,
  type Minor,
  type PriceTier,
} from "@nexum/contracts";
import { formatMoney } from "@nexum/money";
import { volumeTiles } from "@/lib/catalog/volume";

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
 * SORTED, NOT ASSUMED. `priceTiers` is documented as order-independent, so
 * the tiles come from `volumeTiles` (`lib/catalog/volume.ts`), which sorts —
 * the same derivation the product card's "buy more, save more" box reads.
 *
 * LAID OUT AS A "BUNDLE & SAVE" LIST (NX-18, modelled on pepnova.uk at the
 * client's request): one full-width row per quantity — a "2×" chip, the units
 * and the price each on the left; the struck-through full price, the total and
 * the saving on the right. A list of rows rather than a grid of tiles, because
 * with the schedule capped at three units there are only ever three rows, and
 * rows read at 360 px without wrapping a price.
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
  /**
   * A merchandising override for which tile reads "best value" — set for a
   * stack-discount product, whose "Mejor precio" tile is a deliberate choice
   * pinned to one quantity rather than the deepest discount available (see
   * `STACK_DISCOUNT_BEST_PRICE_QUANTITY` in `@nexum/contracts`).
   *
   * Wins over the generic "highest quantity" rule ONLY when a tile at this
   * quantity actually exists on this variant; falls back to that rule
   * untouched otherwise, which is what keeps every other product's tiers
   * exactly as they behaved before this prop existed.
   */
  readonly pinnedBestPriceQuantity?: number;
}

export function PriceTierPicker({
  basePriceGross,
  tiers,
  currency,
  locale,
  quantity,
  onSelectQuantity,
  pinnedBestPriceQuantity,
}: PriceTierPickerProps) {
  const t = useTranslations("product");

  // No tiers is the overwhelming majority of products, and a "stock up and
  // save" section is a promise the product does not make.
  if (tiers.length === 0) return null;

  const tiles = volumeTiles(basePriceGross, tiers);
  // The tile the current quantity actually lands on — the same "highest
  // threshold reached" rule the resolver applies, which is why it is derived
  // from the tiles rather than recomputed against the tiers.
  const activeQuantity = tiles.reduce(
    (best, tile) => (tile.quantity <= quantity ? tile.quantity : best),
    1,
  );
  const highestTierQuantity = tiles[tiles.length - 1]?.quantity;
  // The pin wins only when the variant actually carries a tile at that
  // quantity — defensive, since the API always writes every stack-discount
  // tier, but it costs nothing and means a mismatched pin degrades to the
  // ordinary rule instead of marking no tile at all.
  const pinMatches =
    pinnedBestPriceQuantity !== undefined &&
    tiles.some((tile) => tile.quantity === pinnedBestPriceQuantity);
  const bestValueQuantity = pinMatches ? pinnedBestPriceQuantity : highestTierQuantity;

  return (
    <fieldset className="mt-6" data-testid="price-tier-picker">
      {/* The legend names the group for assistive tech; the visible heading is
          the box's own header row below, where the pepnova layout puts it. */}
      <legend className="sr-only">{t("tiers.stockUpHeading")}</legend>

      <div className="overflow-hidden rounded-xl border border-line bg-paper">
        <div
          aria-hidden="true"
          className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-line bg-surface px-3 py-2"
        >
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-accent" fill="currentColor">
            <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" />
          </svg>
          <span className="text-[11px] font-semibold uppercase tracking-widest text-ink">
            {t("tiers.stockUpHeading")}
          </span>
          <span className="text-[11px] text-muted2">{t("tiers.stockUpHint")}</span>
        </div>

        <div className="flex flex-col gap-2 p-2 pt-3">
          {tiles.map((tile) => {
            const active = tile.quantity === activeQuantity;
            const isBestValue = tile.quantity === bestValueQuantity;
            return (
              <div key={tile.quantity} className="relative">
                {isBestValue && (
                  <span className="absolute -top-2 end-3 z-10 whitespace-nowrap rounded-full bg-ink px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-white">
                    {pinMatches ? t("tiers.bestPrice") : t("tiers.bestValue")}
                  </span>
                )}
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectQuantity(tile.quantity)}
                  className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-start transition ${
                    active
                      ? "border-accent bg-accent/5"
                      : isBestValue
                        ? "border-ink hover:border-accent"
                        : "border-line hover:border-ink"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md font-mono text-xs font-semibold ${
                      active ? "bg-accent text-white" : "bg-surface text-ink"
                    }`}
                  >
                    {tile.quantity}×
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={`text-sm font-medium ${active ? "text-accent" : "text-ink"}`}>
                      {t("tiers.units", { count: tile.quantity })}
                    </span>
                    <span className="font-figure text-[11px] text-muted2">
                      {formatMoney(tile.unit, currency, locale)} / {t("tiers.perUnit")}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end">
                    <span className="flex items-baseline gap-1.5">
                      {tile.savingPercent > 0 && (
                        <span className="font-figure text-[11px] text-muted2 line-through">
                          {formatMoney(tile.compareAtTotal, currency, locale)}
                        </span>
                      )}
                      <span className="font-figure text-base font-semibold text-ink">
                        {formatMoney(tile.total, currency, locale)}
                      </span>
                    </span>
                    {tile.savingPercent > 0 && (
                      <span className="mt-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                        {t("tiers.savingBadge", { percent: tile.savingPercent })}
                      </span>
                    )}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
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
 * The quantity a purchase surface should pre-select on load.
 *
 * The stack-discount pin wins over the ordinary "highest quantity" rule when
 * the product uses it AND the variant actually carries a tile at that
 * quantity — the same defensive match `pinnedBestPriceQuantity` makes above,
 * kept here too so the THREE places that set an initial quantity
 * (`ProductPurchasePanel`'s `useState`, and `QuickAddButton`'s initial pick and
 * its pick on variant switch) share one rule rather than three copies of it.
 */
export function defaultSelectedQuantity(
  tiers: readonly PriceTier[],
  stackDiscountEnabled: boolean,
): number {
  if (
    stackDiscountEnabled &&
    tiers.some((tier) => tier.minQuantity === STACK_DISCOUNT_BEST_PRICE_QUANTITY)
  ) {
    return STACK_DISCOUNT_BEST_PRICE_QUANTITY;
  }
  return bestValueQuantity(tiers) ?? 1;
}
