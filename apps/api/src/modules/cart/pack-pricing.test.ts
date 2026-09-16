import { describe, expect, it } from "vitest";
import { toMinor } from "@nexum/money";

import { allocatePackComponents } from "./pack-pricing";

describe("allocatePackComponents", () => {
  it("sums EXACTLY to the pack's flat price, no cent lost or gained", () => {
    // €54.99 pack, three components priced 1000/2000/3000 — not evenly
    // divisible, so the remainder-distribution is actually exercised.
    const shares = allocatePackComponents(toMinor(5499), [
      { lineId: "a", liveUnitPrice: toMinor(1000) },
      { lineId: "b", liveUnitPrice: toMinor(2000) },
      { lineId: "c", liveUnitPrice: toMinor(3000) },
    ]);

    const total = shares.reduce((sum, share) => sum + share.unitPriceGross, 0);
    expect(total).toBe(5499);
  });

  it("distributes proportionally to each component's own live price, not evenly", () => {
    // b is worth twice a, c is worth three times a — the shares should keep
    // roughly that ratio, not split 1/3 each.
    const shares = allocatePackComponents(toMinor(6000), [
      { lineId: "a", liveUnitPrice: toMinor(1000) },
      { lineId: "b", liveUnitPrice: toMinor(2000) },
      { lineId: "c", liveUnitPrice: toMinor(3000) },
    ]);

    const byId = new Map(shares.map((share) => [share.lineId, share.unitPriceGross]));
    expect(byId.get("a")).toBe(1000);
    expect(byId.get("b")).toBe(2000);
    expect(byId.get("c")).toBe(3000);
  });

  it("still sums exactly with a genuine discount applied (pack cheaper than components)", () => {
    // Components sum to €100.00; the pack sells for €79.99 — an 8-cent-off-even
    // split, so the remainder distribution has real work to do.
    const shares = allocatePackComponents(toMinor(7999), [
      { lineId: "a", liveUnitPrice: toMinor(2500) },
      { lineId: "b", liveUnitPrice: toMinor(2500) },
      { lineId: "c", liveUnitPrice: toMinor(2500) },
      { lineId: "d", liveUnitPrice: toMinor(2500) },
    ]);

    const total = shares.reduce((sum, share) => sum + share.unitPriceGross, 0);
    expect(total).toBe(7999);
    // Every share is a real, non-negative integer.
    for (const share of shares) {
      expect(Number.isInteger(share.unitPriceGross)).toBe(true);
      expect(share.unitPriceGross).toBeGreaterThanOrEqual(0);
    }
  });

  it("handles the maximum component count (6) and still balances exactly", () => {
    const components = Array.from({ length: 6 }, (_, index) => ({
      lineId: `line-${index}`,
      liveUnitPrice: toMinor(1111 + index * 137),
    }));

    const shares = allocatePackComponents(toMinor(9999), components);

    expect(shares).toHaveLength(6);
    const total = shares.reduce((sum, share) => sum + share.unitPriceGross, 0);
    expect(total).toBe(9999);
  });

  it("gives a single component the whole pack price", () => {
    const shares = allocatePackComponents(toMinor(2500), [
      { lineId: "only", liveUnitPrice: toMinor(9999) },
    ]);

    expect(shares).toEqual([{ lineId: "only", unitPriceGross: 2500 }]);
  });
});
