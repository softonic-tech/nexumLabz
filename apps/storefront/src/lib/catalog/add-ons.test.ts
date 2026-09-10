import { beforeEach, describe, expect, it, vi } from "vitest";
import { ADD_ON_LIMIT, fetchAddOns } from "@/lib/catalog/add-ons";
import { buildProduct, buildVariant, fixtureId } from "@/test/catalog-fixtures";

/**
 * WHICH products may be offered as add-ons.
 *
 * The rule is one flag — `listed: false` — but the two failure modes it guards
 * are not symmetrical. Showing a LISTED product in the strip is merely
 * redundant; the reverse, a strip that dies when the API hiccups, takes the buy
 * button down with it on the page that sells. Hence the last test here.
 */

const { fetchAllProducts } = vi.hoisted(() => ({ fetchAllProducts: vi.fn() }));
vi.mock("@/lib/api", () => ({ fetchAllProducts }));

/** A product with a distinct id per slot, so a filtered list is unambiguous. */
function product(slot: number, slug: string, listed: boolean, overrides = {}) {
  const id = fixtureId(slot);
  return buildProduct({
    id,
    slug,
    listed,
    variants: [buildVariant({ id: fixtureId(slot + 1), productId: id, sku: `NX-${slug}` })],
    ...overrides,
  });
}

describe("fetchAddOns", () => {
  beforeEach(() => {
    // Braced: an arrow returning the mock would be read by Vitest as a TEARDOWN
    // callback and re-invoked after every test.
    fetchAllProducts.mockReset();
  });

  it("returns the unlisted products and none of the listed ones", async () => {
    const water = product(0, "agua-bacteriostatica", false);
    const syringes = product(2, "jeringas", false);
    fetchAllProducts.mockResolvedValue([product(4, "creatina", true), water, syringes]);

    const result = await fetchAddOns({ locale: "es" });

    expect(result.map((entry) => entry.slug)).toEqual(["agua-bacteriostatica", "jeringas"]);
  });

  it("never offers the product whose page this is", async () => {
    // An add-on has a detail page of its own, and that page runs this code.
    const self = product(0, "agua-bacteriostatica", false);
    fetchAllProducts.mockResolvedValue([self, product(2, "jeringas", false)]);

    const result = await fetchAddOns({ locale: "es", excludeProductId: self.id });

    expect(result.map((entry) => entry.slug)).toEqual(["jeringas"]);
  });

  it("drops an add-on nothing can be bought from", async () => {
    const id = fixtureId(0);
    const soldOut = buildProduct({
      id,
      slug: "jeringas",
      listed: false,
      variants: [
        buildVariant({ id: fixtureId(1), productId: id, available: 0, allowBackorder: false }),
      ],
    });
    fetchAllProducts.mockResolvedValue([soldOut, product(2, "agua", false)]);

    const result = await fetchAddOns({ locale: "es" });

    expect(result.map((entry) => entry.slug)).toEqual(["agua"]);
  });

  it("counts a backorderable variant as purchasable", async () => {
    const id = fixtureId(0);
    const backorder = buildProduct({
      id,
      slug: "jeringas",
      listed: false,
      variants: [
        buildVariant({ id: fixtureId(1), productId: id, available: 0, allowBackorder: true }),
      ],
    });
    fetchAllProducts.mockResolvedValue([backorder]);

    expect(await fetchAddOns({ locale: "es" })).toHaveLength(1);
  });

  it("caps the strip rather than turning it into a second catalog", async () => {
    fetchAllProducts.mockResolvedValue(
      Array.from({ length: ADD_ON_LIMIT + 3 }, (_unused, index) =>
        product(index * 2, `addon-${index}`, false),
      ),
    );

    expect(await fetchAddOns({ locale: "es" })).toHaveLength(ADD_ON_LIMIT);
  });

  it("returns nothing — and does NOT throw — when the catalog read fails", async () => {
    // The product page renders this. An upsell may never break the page that
    // sells, so every failure has to arrive here as "no strip".
    fetchAllProducts.mockRejectedValue(new Error("API request failed (503)"));

    await expect(fetchAddOns({ locale: "es" })).resolves.toEqual([]);
  });
});
