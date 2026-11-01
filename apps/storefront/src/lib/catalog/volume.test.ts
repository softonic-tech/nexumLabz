import { describe, expect, it } from "vitest";
import { toMinor } from "@nexum/contracts";

import { buildProduct, buildVariant } from "@/test/catalog-fixtures";
import { cardVolumeOffers, volumeTiles } from "./volume";

describe("volumeTiles", () => {
  it("leads with one unit at the base price, then each tier ascending", () => {
    const tiles = volumeTiles(toMinor(5499), [
      { minQuantity: 3, unitPriceGross: toMinor(4674) },
      { minQuantity: 2, unitPriceGross: toMinor(4949) },
    ]);

    expect(tiles.map((tile) => tile.quantity)).toEqual([1, 2, 3]);
    expect(tiles[0]).toEqual({
      quantity: 1,
      unit: 5499,
      total: 5499,
      compareAtTotal: 5499,
      savingPercent: 0,
    });
  });

  it("totals in integer minor units and measures the saving against the base price", () => {
    const [, two, three] = volumeTiles(toMinor(5499), [
      { minQuantity: 2, unitPriceGross: toMinor(4949) },
      { minQuantity: 3, unitPriceGross: toMinor(4674) },
    ]);

    expect(two).toMatchObject({ total: 9898, compareAtTotal: 10998, savingPercent: 10 });
    // 4674 × 3 = 14022 — never 140.22000000000003.
    expect(three).toMatchObject({ total: 14022, compareAtTotal: 16497, savingPercent: 15 });
  });

  it("reports no saving rather than NaN at a zero base price", () => {
    const [, tier] = volumeTiles(toMinor(0), [{ minQuantity: 2, unitPriceGross: toMinor(0) }]);
    expect(tier?.savingPercent).toBe(0);
  });
});

describe("cardVolumeOffers", () => {
  it("lists the primary variant's discounted quantities, without the one-unit base", () => {
    const product = buildProduct({
      variants: [
        buildVariant({
          priceGross: 4999,
          priceTiers: [
            { minQuantity: 2, unitPriceGross: 4499 },
            { minQuantity: 3, unitPriceGross: 4249 },
          ],
        }),
      ],
    });

    expect(cardVolumeOffers(product).map((offer) => [offer.quantity, offer.savingPercent])).toEqual([
      [2, 10],
      [3, 15],
    ]);
  });

  it("is empty for a product with no tiers", () => {
    expect(cardVolumeOffers(buildProduct())).toEqual([]);
  });

  it("skips a tier that saves nothing, so the card never claims a 0 % saving", () => {
    const product = buildProduct({
      variants: [buildVariant({ priceGross: 4999, priceTiers: [{ minQuantity: 2, unitPriceGross: 4999 }] })],
    });

    expect(cardVolumeOffers(product)).toEqual([]);
  });
});
