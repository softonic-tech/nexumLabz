import { beforeEach, describe, expect, it, vi } from "vitest";
import { ADD_ON_LIMIT, fetchAddOns } from "@/lib/catalog/add-ons";
import { buildProduct, buildVariant, fixtureId } from "@/test/catalog-fixtures";

/**
 * WHICH add-ons a product page offers, now that the answer belongs to the
 * product rather than to the catalogue.
 *
 * The two failure modes are not symmetrical. Offering one add-on too many is
 * merely untidy; a strip that dies when the API hiccups takes the buy button
 * down with it on the page that sells. Hence the last test here.
 */

const { fetchProductAddOns } = vi.hoisted(() => ({ fetchProductAddOns: vi.fn() }));
vi.mock("@/lib/api", () => ({ fetchProductAddOns }));

/** A product with a distinct id per slot, so a filtered list is unambiguous. */
function product(slot: number, slug: string, overrides = {}) {
  const id = fixtureId(slot);
  return buildProduct({
    id,
    slug,
    variants: [buildVariant({ id: fixtureId(slot + 1), productId: id, sku: `NX-${slug}` })],
    ...overrides,
  });
}

/** The page's own product, naming `count` add-ons it offers. */
function host(count: number) {
  return buildProduct({
    id: fixtureId(90),
    slug: "creatina",
    addOns: Array.from({ length: count }, (_unused, index) => ({
      id: fixtureId(index * 2),
      slug: `addon-${index}`,
      sortOrder: index,
    })),
  });
}

describe("fetchAddOns", () => {
  beforeEach(() => {
    // Braced: an arrow returning the mock would be read by Vitest as a TEARDOWN
    // callback and re-invoked after every test.
    fetchProductAddOns.mockReset();
  });

  it("makes no request at all when the product names no add-ons", async () => {
    // THE COMMON CASE, and the reason the refs travel on the product. Most
    // products offer nothing, and they should cost nothing to render. It is
    // also what keeps an old API uneventful: the contract defaults `addOns` to
    // [], so a server that predates the join table simply yields no strip.
    const result = await fetchAddOns({ product: host(0) });

    expect(result).toEqual([]);
    expect(fetchProductAddOns).not.toHaveBeenCalled();
  });

  it("asks for the add-ons of THIS product, by slug", async () => {
    fetchProductAddOns.mockResolvedValue([product(0, "agua-bacteriostatica")]);

    const result = await fetchAddOns({ product: host(1) });

    expect(fetchProductAddOns).toHaveBeenCalledWith("creatina");
    expect(result.map((entry) => entry.slug)).toEqual(["agua-bacteriostatica"]);
  });

  it("drops an add-on nothing can be bought from", async () => {
    const id = fixtureId(0);
    const soldOut = buildProduct({
      id,
      slug: "jeringas",
      variants: [
        buildVariant({ id: fixtureId(1), productId: id, available: 0, allowBackorder: false }),
      ],
    });
    fetchProductAddOns.mockResolvedValue([soldOut, product(2, "agua")]);

    const result = await fetchAddOns({ product: host(2) });

    expect(result.map((entry) => entry.slug)).toEqual(["agua"]);
  });

  it("counts a backorderable variant as purchasable", async () => {
    const id = fixtureId(0);
    const backorder = buildProduct({
      id,
      slug: "jeringas",
      variants: [
        buildVariant({ id: fixtureId(1), productId: id, available: 0, allowBackorder: true }),
      ],
    });
    fetchProductAddOns.mockResolvedValue([backorder]);

    expect(await fetchAddOns({ product: host(1) })).toHaveLength(1);
  });

  it("caps the strip rather than turning it into a second catalog", async () => {
    fetchProductAddOns.mockResolvedValue(
      Array.from({ length: ADD_ON_LIMIT + 3 }, (_unused, index) =>
        product(index * 2, `addon-${index}`),
      ),
    );

    expect(await fetchAddOns({ product: host(ADD_ON_LIMIT + 3) })).toHaveLength(ADD_ON_LIMIT);
  });

  it("returns nothing — and does NOT throw — when the read fails", async () => {
    // The product page renders this. An upsell may never break the page that
    // sells, so every failure has to arrive here as "no strip".
    fetchProductAddOns.mockRejectedValue(new Error("API request failed (503)"));

    await expect(fetchAddOns({ product: host(1) })).resolves.toEqual([]);
  });
});
