import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addItem,
  buildCheckoutUrl,
  getCart,
  getStoredCartKey,
  removeItem,
  storeCartKey,
  updateItem,
} from "@/lib/wp/cocart";

const emptyCart = {
  items: [],
  item_count: 0,
  totals: { total: "0", currency_code: "USD", currency_minor_unit: 2 },
};

function cartResponse(headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(emptyCart), { status: 200, headers });
}

function clearCartKeyCookie() {
  document.cookie = "nexum_cart_key=; max-age=0; path=/";
}

describe("cocart client", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    clearCartKeyCookie();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearCartKeyCookie();
  });

  it("stores and reads the cart key cookie", () => {
    expect(getStoredCartKey()).toBeNull();
    storeCartKey("abc123");
    expect(getStoredCartKey()).toBe("abc123");
  });

  it("addItem posts id/quantity as strings and captures the returned cart key", async () => {
    fetchMock.mockResolvedValue(cartResponse({ "CoCart-API-Cart-Key": "key-from-wp" }));
    await addItem(42, 2);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://wp.test/wp-json/cocart/v2/cart/add-item");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ id: "42", quantity: "2" });
    expect(getStoredCartKey()).toBe("key-from-wp");
  });

  it("appends cart_key to subsequent requests", async () => {
    storeCartKey("existing-key");
    fetchMock.mockResolvedValue(cartResponse());
    await getCart();
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://wp.test/wp-json/cocart/v2/cart?cart_key=existing-key",
    );
  });

  it("updateItem and removeItem target the item key", async () => {
    storeCartKey("k");
    fetchMock.mockResolvedValue(cartResponse());
    await updateItem("item-9", 3);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://wp.test/wp-json/cocart/v2/cart/item/item-9?cart_key=k",
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ quantity: "3" });

    await removeItem("item-9");
    expect(fetchMock.mock.calls[1][1].method).toBe("DELETE");
  });

  it("throws the WP error message on failure", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ message: "Product is out of stock." }), { status: 400 }),
    );
    await expect(addItem(1)).rejects.toThrow("Product is out of stock.");
  });

  it("buildCheckoutUrl produces the cocart-load-cart redirect", () => {
    expect(buildCheckoutUrl("my key")).toBe(
      "https://wp.test/checkout/?cocart-load-cart=my%20key",
    );
  });
});
