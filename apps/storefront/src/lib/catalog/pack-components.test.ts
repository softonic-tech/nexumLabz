import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchPackComponents } from "@/lib/catalog/pack-components";
import { buildProduct, buildVariant, fixtureId } from "@/test/catalog-fixtures";

/**
 * WHICH products a pack's read-only "this pack includes…" panel resolves,
 * mirroring `add-ons.test.ts` almost exactly — same failure-degrades-to-empty
 * requirement, for the same reason: this runs on the page that sells.
 */

const { fetchProductPackComponents } = vi.hoisted(() => ({
  fetchProductPackComponents: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ fetchProductPackComponents }));

function component(slot: number, slug: string) {
  const id = fixtureId(slot);
  const variantId = fixtureId(slot + 1);
  return {
    product: buildProduct({
      id,
      slug,
      variants: [buildVariant({ id: variantId, productId: id, sku: `NX-${slug}` })],
    }),
    variantId,
    quantity: 1,
    sortOrder: 0,
  };
}

/** The pack product, naming `count` components it is made of. */
function pack(count: number) {
  return buildProduct({
    id: fixtureId(90),
    slug: "pack-recuperacion",
    kind: "PACK",
    packComponents: Array.from({ length: count }, (_unused, index) => ({
      id: fixtureId(index * 2),
      slug: `component-${index}`,
      sortOrder: index,
      variantId: fixtureId(index * 2 + 1),
    })),
  });
}

describe("fetchPackComponents", () => {
  beforeEach(() => {
    fetchProductPackComponents.mockReset();
  });

  it("makes no request at all for a non-PACK product", async () => {
    const result = await fetchPackComponents(pack(0));

    expect(result).toEqual([]);
    expect(fetchProductPackComponents).not.toHaveBeenCalled();
  });

  it("asks for the components of THIS pack, by slug", async () => {
    fetchProductPackComponents.mockResolvedValue([component(0, "creatina")]);

    const result = await fetchPackComponents(pack(1));

    expect(fetchProductPackComponents).toHaveBeenCalledWith("pack-recuperacion");
    expect(result.map((entry) => entry.product.slug)).toEqual(["creatina"]);
  });

  it("does NOT filter out a currently out-of-stock component — the pack contents are what they are", async () => {
    const id = fixtureId(0);
    const variantId = fixtureId(1);
    const soldOut = {
      product: buildProduct({
        id,
        slug: "magnesio",
        variants: [
          buildVariant({ id: variantId, productId: id, available: 0, allowBackorder: false }),
        ],
      }),
      variantId,
      quantity: 1,
      sortOrder: 0,
    };
    fetchProductPackComponents.mockResolvedValue([soldOut]);

    const result = await fetchPackComponents(pack(1));

    expect(result.map((entry) => entry.product.slug)).toEqual(["magnesio"]);
  });

  it("returns nothing — and does NOT throw — when the read fails", async () => {
    fetchProductPackComponents.mockRejectedValue(new Error("API request failed (503)"));

    await expect(fetchPackComponents(pack(1))).resolves.toEqual([]);
  });
});
