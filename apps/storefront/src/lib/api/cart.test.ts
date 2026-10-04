import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  addCartItem,
  addPackToCart,
  applyDiscountCode,
  clearCart,
  fetchCart,
  removeCartItem,
  removeDiscountCode,
  removePack,
  updateCartItemQuantity,
  validateCart,
} from "@/lib/api/cart";
import { CART_TOKEN_COOKIE, readStoredCartToken } from "@/lib/api/cart-token";

const TOKEN = "17I8KugQ3nQnQvJmXk9wYQ1cZ2bF4tR6sN8pL0aB1cD";
const OTHER_TOKEN = "ZZI8KugQ3nQnQvJmXk9wYQ1cZ2bF4tR6sN8pL0aB1cD";
const VARIANT_ID = "8c2d1e0f-3a4b-4c5d-8e9f-0a1b2c3d4e5f";
const ITEM_ID = "5d4c3b2a-1e0f-4a9b-8c7d-6e5f4a3b2c1d";

/** A complete, `.strict()`-valid `cartSchema` payload. */
const CART = {
  id: "a0b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
  customerId: null,
  items: [
    {
      id: ITEM_ID,
      variantId: VARIANT_ID,
      productId: "3f1a5f4e-1c2b-4f6a-9d3e-2b7c8a9d0e11",
      productSlug: "creatine-monohydrate",
      name: "Creatina Monohidrato",
      variantName: null,
      sku: "NX-CRE-300",
      imageUrl: null,
      quantity: 2,
      unitPriceGross: 1990,
      lineTotalGross: 3980,
      priceChanged: false,
      packProductId: null,
      packInstanceId: null,
    },
  ],
  itemCount: 2,
  totals: {
    currency: "EUR",
    subtotal: 3980,
    discountTotal: 0,
    shippingTotal: 0,
    taxTotal: 691,
    grandTotal: 3980,
  },
  discountCode: null,
  discountCodes: [],
  problems: [],
  expiresAt: "2026-08-19T10:00:00.000Z",
  updatedAt: "2026-07-20T10:00:00.000Z",
};

function cartResponse(body: unknown = CART, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function wipeCookies(): void {
  for (const pair of document.cookie.split(";")) {
    const name = pair.split("=")[0]?.trim();
    if (name) document.cookie = `${name}=; path=/; max-age=0`;
  }
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = "https://api.test";
  wipeCookies();
});

afterEach(() => {
  vi.unstubAllGlobals();
  wipeCookies();
  delete process.env.NEXT_PUBLIC_API_URL;
});

/** The request init of call `index`, narrowed for assertions. */
function initOf(fetchMock: ReturnType<typeof vi.fn<typeof fetch>>, index = 0): RequestInit {
  return fetchMock.mock.calls[index]?.[1] ?? {};
}

function headersOf(fetchMock: ReturnType<typeof vi.fn<typeof fetch>>, index = 0): Record<string, string> {
  const headers = initOf(fetchMock, index).headers;
  return headers === undefined ? {} : (headers as Record<string, string>);
}

describe("cart session", () => {
  it("persists the token the API mints on cart creation", async () => {
    // The token travels ONLY in a response header, never in the body — and the
    // browser can read it only because the API lists it in CORS exposedHeaders.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => cartResponse(CART, 200, { "x-cart-token": TOKEN })),
    );

    const { issuedToken } = await fetchCart();

    expect(issuedToken).toBe(TOKEN);
    expect(readStoredCartToken()).toBe(TOKEN);
  });

  it("presents the stored token on the next request", async () => {
    document.cookie = `${CART_TOKEN_COOKIE}=${TOKEN}; path=/`;
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    await fetchCart();

    expect(headersOf(fetchMock)["x-cart-token"]).toBe(TOKEN);
  });

  it("reports no issued token on a plain read", async () => {
    // Reads never re-issue; only the request that CREATED the cart mints one.
    document.cookie = `${CART_TOKEN_COOKIE}=${TOKEN}; path=/`;
    vi.stubGlobal("fetch", vi.fn(async () => cartResponse()));

    const { issuedToken } = await fetchCart();

    expect(issuedToken).toBeNull();
  });

  it("lets a server-side caller supply the token explicitly", async () => {
    // A server component has no `document`; it holds the token itself.
    document.cookie = `${CART_TOKEN_COOKIE}=${TOKEN}; path=/`;
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    await fetchCart({ cartToken: OTHER_TOKEN });

    expect(headersOf(fetchMock)["x-cart-token"]).toBe(OTHER_TOKEN);
  });

  it("treats an EXPLICIT null token as deliberately anonymous", async () => {
    document.cookie = `${CART_TOKEN_COOKIE}=${TOKEN}; path=/`;
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    await fetchCart({ cartToken: null });

    expect(headersOf(fetchMock)).not.toHaveProperty("x-cart-token");
  });

  it("NEVER caches a cart", async () => {
    // A cart is per-visitor state behind a bearer token. A cached one served to
    // a second visitor is the worst cache bug an ecommerce site can have.
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    await fetchCart();

    expect(initOf(fetchMock)).toMatchObject({ cache: "no-store" });
    expect(initOf(fetchMock)).not.toHaveProperty("next");
  });

  it("asks for the cart in the requested language", async () => {
    // The API used to pin Spanish inside its Prisma adapter, so an English
    // shopper's basket came back "Creatina Monohidrato" with no way to ask
    // otherwise.
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    await fetchCart({ locale: "en" });

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.test/v1/cart?locale=en");
  });
});

describe("cart mutations", () => {
  it("adds a VARIANT, not a product", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    await addCartItem({ variantId: VARIANT_ID, quantity: 2 });

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.test/v1/cart/items?locale=es");
    expect(initOf(fetchMock)).toMatchObject({ method: "POST" });
    expect(initOf(fetchMock).body).toBe(JSON.stringify({ variantId: VARIANT_ID, quantity: 2 }));
  });

  it("sends the quantity as a NUMBER", async () => {
    // The API types quantity as a number: a stringified quantity is a 400 rather
    // than a silent coercion, so the client must not stringify it.
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    await addCartItem({ variantId: VARIANT_ID, quantity: 1 });

    expect(initOf(fetchMock).body).toContain('"quantity":1');
  });

  it("REJECTS an add that exceeds the per-line ceiling before sending it", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    await expect(addCartItem({ variantId: VARIANT_ID, quantity: 100 })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("REJECTS an add whose variant id is not a uuid", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    await expect(addCartItem({ variantId: "42", quantity: 1 })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("PATCHes a line quantity, allowing zero because zero removes the line", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    await updateCartItemQuantity(ITEM_ID, 0);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `https://api.test/v1/cart/items/${ITEM_ID}?locale=es`,
    );
    expect(initOf(fetchMock)).toMatchObject({ method: "PATCH" });
    expect(initOf(fetchMock).body).toBe('{"quantity":0}');
  });

  it("DELETEs one line and DELETEs the whole cart on different paths", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    await removeCartItem(ITEM_ID);
    await clearCart();

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `https://api.test/v1/cart/items/${ITEM_ID}?locale=es`,
    );
    expect(initOf(fetchMock, 0)).toMatchObject({ method: "DELETE" });
    expect(fetchMock.mock.calls[1]?.[0]).toBe("https://api.test/v1/cart?locale=es");
    expect(initOf(fetchMock, 1)).toMatchObject({ method: "DELETE" });
  });

  it("adds a whole PACK by its product id, never a variant id", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    const PACK_PRODUCT_ID = "6f2504e0-4f89-41d3-9a0c-0305e82c3301";
    await addPackToCart({ packProductId: PACK_PRODUCT_ID, quantity: 2 });

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.test/v1/cart/packs?locale=es");
    expect(initOf(fetchMock)).toMatchObject({ method: "POST" });
    expect(initOf(fetchMock).body).toBe(
      JSON.stringify({ packProductId: PACK_PRODUCT_ID, quantity: 2 }),
    );
  });

  it("REJECTS a pack quantity past the API's ceiling of 10 before sending it", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      addPackToCart({ packProductId: VARIANT_ID, quantity: 11 }),
    ).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("DELETEs every line of one pack instance in a single call", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    const PACK_INSTANCE_ID = "7f2504e0-4f89-41d3-9a0c-0305e82c3301";
    await removePack(PACK_INSTANCE_ID);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `https://api.test/v1/cart/packs/${PACK_INSTANCE_ID}?locale=es`,
    );
    expect(initOf(fetchMock)).toMatchObject({ method: "DELETE" });
  });

  it("surfaces line problems by CODE, which is what the UI must translate", async () => {
    const problem = {
      itemId: ITEM_ID,
      code: "INSUFFICIENT_STOCK",
      message: "Only 1 left",
      availableQuantity: 1,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => cartResponse({ ...CART, problems: [problem] })),
    );

    const { cart } = await validateCart({ countryCode: "ES" });

    // `message` is untranslated English from the API; the storefront switches on
    // `code` against messages/{es,en}.json and never renders the message.
    expect(cart.problems[0]?.code).toBe("INSUFFICIENT_STOCK");
    expect(cart.problems[0]?.availableQuantity).toBe(1);
  });

  it("validates with no destination when none is known yet", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    await validateCart();

    expect(initOf(fetchMock).body).toBe("{}");
  });

  it("applies and removes a discount code", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    await applyDiscountCode("  WELCOME10  ");
    await removeDiscountCode();

    expect(initOf(fetchMock, 0)).toMatchObject({ method: "PUT" });
    // Trimmed at the boundary: a pasted code with whitespace is the customer's
    // most common input and must not read as an invalid coupon.
    expect(initOf(fetchMock, 0).body).toBe('{"code":"WELCOME10"}');
    expect(initOf(fetchMock, 1)).toMatchObject({ method: "DELETE" });
    expect(fetchMock.mock.calls[1]?.[0]).toBe("https://api.test/v1/cart/discount?locale=es");
  });

  it("REJECTS an empty discount code without spending a request", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => cartResponse());
    vi.stubGlobal("fetch", fetchMock);

    await expect(applyDiscountCode("   ")).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("REJECTS a cart body that is not the contracted shape", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => cartResponse({ ...CART, totals: { ...CART.totals, grandTotal: "39.80" } })),
    );

    // Money is INTEGER minor units end to end. A decimal string here would
    // render as a price nobody charged.
    await expect(fetchCart()).rejects.toThrow();
  });
});
