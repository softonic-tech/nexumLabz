import type { Minor, PriceTier, PublicProduct } from "@nexum/contracts";
import { multiply } from "@nexum/money";
import { primaryVariant } from "@/lib/catalog/view";

/**
 * Volume pricing ("buy 2, buy 3"), resolved for display.
 *
 * ONE DERIVATION, TWO SURFACES. The product page's tier picker and the product
 * card's "buy more, save more" box both read their figures from here, so the
 * card can never advertise a saving the page (and the cart) does not give.
 * Every unit price is a stored `priceTiers` row — the same rows the cart
 * resolves through `resolveUnitPrice` — and every total is integer minor units
 * multiplied by an integer quantity.
 */
export interface VolumeTile {
  readonly quantity: number;
  readonly unit: Minor;
  readonly total: Minor;
  /** What `quantity` units would have cost at the base unit price. */
  readonly compareAtTotal: Minor;
  /** Whole percent off the base unit price; 0 on the base tile itself. */
  readonly savingPercent: number;
}

/**
 * The base tile (one unit at the variant's own price) plus one tile per tier,
 * ascending.
 *
 * SORTED HERE, NOT ASSUMED: `priceTiers` is documented as order-independent.
 * The saving is measured against the BASE unit price, never the previous
 * tile — "−15 %" has to mean "against what one unit costs", the only baseline
 * a shopper can check against the headline price.
 */
export function volumeTiles(basePriceGross: Minor, tiers: readonly PriceTier[]): readonly VolumeTile[] {
  const sorted = [...tiers].sort((a, b) => a.minQuantity - b.minQuantity);

  const tiles: VolumeTile[] = [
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
        basePriceGross === 0 ? 0 : Math.round((1 - tier.unitPriceGross / basePriceGross) * 100),
    });
  }

  return tiles;
}

/**
 * The offers worth advertising on a product CARD: the primary variant's tiers
 * that actually save something. Empty for the (usual) product with no tiers,
 * and for a pack, whose single variant carries none.
 *
 * The primary variant is the one whose price the card already shows
 * (`primaryVariant`), so the box and the headline price describe the same
 * variant.
 */
export function cardVolumeOffers(product: PublicProduct): readonly VolumeTile[] {
  const variant = primaryVariant(product);
  if (variant === undefined || variant.priceTiers.length === 0) return [];
  return volumeTiles(variant.price.gross, variant.priceTiers).filter(
    (tile) => tile.quantity > 1 && tile.savingPercent > 0,
  );
}
