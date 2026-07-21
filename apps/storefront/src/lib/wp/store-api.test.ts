import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getProductBySlug, getProducts } from "@/lib/wp/store-api";

const product = (id: number, slug: string) => ({
  id,
  name: slug.toUpperCase(),
  slug,
  short_description: "",
  description: "",
  on_sale: false,
  // A real Store API response always carries a price block (mu-plugin v2.0.0),
  // and getProducts now parses the response, so the fixture must reflect that.
  prices: {
    price: "0",
    regular_price: "0",
    sale_price: "0",
    currency_code: "USD",
    currency_symbol: "$",
    currency_minor_unit: 2,
  },
  images: [],
  categories: [],
});

describe("store-api", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("getProducts requests the Store API with per_page and revalidate tags", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify([product(1, "bpc-157")]), { status: 200 }),
    );
    const result = await getProducts();
    expect(result).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(
      "https://wp.test/wp-json/wc/store/v1/products?per_page=100",
    );
    expect(init).toMatchObject({ next: { revalidate: 60, tags: ["products"] } });
  });

  it("getProducts passes orderby", async () => {
    fetchMock.mockResolvedValue(new Response("[]", { status: 200 }));
    await getProducts({ orderby: "popularity", perPage: 8 });
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://wp.test/wp-json/wc/store/v1/products?per_page=8&orderby=popularity",
    );
  });

  it("getProducts throws on a non-OK response", async () => {
    fetchMock.mockResolvedValue(new Response("err", { status: 500 }));
    await expect(getProducts()).rejects.toThrow("Store API request failed (500)");
  });

  it("getProductBySlug returns the first match or null", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify([product(2, "tb-500")]), { status: 200 }),
    );
    const found = await getProductBySlug("tb-500");
    expect(found?.id).toBe(2);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://wp.test/wp-json/wc/store/v1/products?slug=tb-500",
    );

    fetchMock.mockResolvedValue(new Response("[]", { status: 200 }));
    expect(await getProductBySlug("nope")).toBeNull();
  });
});
