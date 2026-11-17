import { describe, expect, it } from "vitest";
import type { CartItem } from "@nexum/contracts";
import { toMinor } from "@nexum/money";

import { groupCartItems } from "./group-pack-lines";

function item(overrides: Partial<CartItem> = {}): CartItem {
  return {
    id: "11111111-0000-4000-8000-000000000001",
    variantId: "22222222-0000-4000-8000-000000000001",
    productId: "33333333-0000-4000-8000-000000000001",
    productSlug: "creatine",
    name: "Creatina",
    variantName: null,
    sku: "NX-CRE-300",
    imageUrl: null,
    quantity: 1,
    unitPriceGross: toMinor(1000),
    lineTotalGross: toMinor(1000),
    priceChanged: false,
    packProductId: null,
    packInstanceId: null,
    category: null,
    freeQuantity: 0,
    ...overrides,
  };
}

describe("groupCartItems", () => {
  it("passes a standalone line through unchanged", () => {
    const line = item({ id: "a" });

    const rows = groupCartItems([line]);

    expect(rows).toEqual([{ kind: "item", item: line }]);
  });

  it("groups every line sharing a packInstanceId into one pack row", () => {
    const a = item({
      id: "a",
      packProductId: "pack-1",
      packInstanceId: "instance-1",
      lineTotalGross: toMinor(1000),
    });
    const b = item({
      id: "b",
      packProductId: "pack-1",
      packInstanceId: "instance-1",
      lineTotalGross: toMinor(2000),
    });

    const rows = groupCartItems([a, b]);

    expect(rows).toEqual([
      {
        kind: "pack",
        packInstanceId: "instance-1",
        packProductId: "pack-1",
        items: [a, b],
        lineTotalGross: toMinor(3000),
      },
    ]);
  });

  it("sums the group's lineTotalGross EXACTLY, with no rounding drift", () => {
    const rows = groupCartItems([
      item({ id: "a", packProductId: "p", packInstanceId: "i", lineTotalGross: toMinor(1833) }),
      item({ id: "b", packProductId: "p", packInstanceId: "i", lineTotalGross: toMinor(1833) }),
      item({ id: "c", packProductId: "p", packInstanceId: "i", lineTotalGross: toMinor(1833) }),
    ]);

    expect(rows[0]?.kind).toBe("pack");
    expect(rows[0]?.kind === "pack" && rows[0].lineTotalGross).toBe(toMinor(5499));
  });

  it("keeps two DIFFERENT pack instances as two separate groups", () => {
    const rows = groupCartItems([
      item({ id: "a", packProductId: "p1", packInstanceId: "i1" }),
      item({ id: "b", packProductId: "p2", packInstanceId: "i2" }),
    ]);

    expect(rows).toHaveLength(2);
    expect(rows[0]?.kind).toBe("pack");
    expect(rows[1]?.kind).toBe("pack");
  });

  it("emits a group at the position of its FIRST line, folding a later non-adjacent line into it", () => {
    const packA = item({ id: "a", packProductId: "p", packInstanceId: "i" });
    const standalone = item({ id: "b" });
    const packC = item({ id: "c", packProductId: "p", packInstanceId: "i" });

    const rows = groupCartItems([packA, standalone, packC]);

    // Two rows, not three: the group appears once, at packA's position, and
    // packC — though not adjacent — folds into that same group rather than
    // starting a second one.
    expect(rows).toHaveLength(2);
    expect(rows[0]?.kind).toBe("pack");
    expect(rows[0]?.kind === "pack" && rows[0].items).toEqual([packA, packC]);
    expect(rows[1]).toEqual({ kind: "item", item: standalone });
  });

  it("treats a line with only ONE of the two pack fields set as standalone", () => {
    // Cannot happen from a real API response (the two are set together or both
    // null), but the grouping logic itself should not silently misclassify it.
    const line = item({ packProductId: "p", packInstanceId: null });

    const rows = groupCartItems([line]);

    expect(rows).toEqual([{ kind: "item", item: line }]);
  });

  it("returns an empty list for an empty cart", () => {
    expect(groupCartItems([])).toEqual([]);
  });
});
