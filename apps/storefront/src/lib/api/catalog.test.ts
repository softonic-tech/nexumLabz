import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  fetchAllProducts,
  fetchCategories,
  fetchProductBySlug,
  fetchProductPackComponents,
  fetchProducts,
  type ProductListOptions,
} from "@/lib/api/catalog";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * A minimal but COMPLETE `publicProductSchema` payload.
 *
 * Complete matters: the schema is `.strict()` and every key below is required,
 * so this fixture doubles as documentation of the shape the storefront must be
 * able to render. Note what is absent from `inventory` — `onHand`, `reserved`
 * and `lowStockThreshold` are not part of the public projection.
 */
const PRODUCT = {
  id: "3f1a5f4e-1c2b-4f6a-9d3e-2b7c8a9d0e11",
  slug: "creatine-monohydrate",
  status: "ACTIVE",
  taxClass: "STANDARD",
  translations: [
    { locale: "es", name: "Creatina Monohidrato", shortDescription: "", description: "" },
    { locale: "en", name: "Creatine Monohydrate", shortDescription: "", description: "" },
  ],
  variants: [
    {
      id: "8c2d1e0f-3a4b-4c5d-8e9f-0a1b2c3d4e5f",
      productId: "3f1a5f4e-1c2b-4f6a-9d3e-2b7c8a9d0e11",
      sku: "NX-CRE-300",
      name: null,
      options: {},
      price: {
        currency: "EUR",
        net: 2851,
        tax: 599,
        gross: 3450,
        compareAtGross: null,
        taxRateBps: 2100,
      },
      weightGrams: 300,
      inventory: {
        variantId: "8c2d1e0f-3a4b-4c5d-8e9f-0a1b2c3d4e5f",
        available: 6,
        allowBackorder: false,
      },
      batch: null,
      image: null,
      isActive: true,
      version: 0,
    },
  ],
  media: [],
  categories: [],
  restrictedCountries: [],
  createdAt: "2026-07-20T10:00:00.000Z",
  updatedAt: "2026-07-20T10:00:00.000Z",
  deletedAt: null,
};

const PAGE = { items: [PRODUCT], nextCursor: null, hasMore: false };

/** `GET /:slug/pack-components` wraps each product with its pinned variant. */
const PACK_COMPONENT_PAGE = {
  items: [{ product: PRODUCT, variantId: PRODUCT.variants[0]?.id, quantity: 1, sortOrder: 0 }],
  nextCursor: null,
  hasMore: false,
};

const CATEGORY = {
  id: "b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e",
  slug: "recovery",
  name: { es: "Recuperación", en: "Recovery" },
  sortOrder: 0,
  productCount: 1,
};

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = "https://api.test";
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.NEXT_PUBLIC_API_URL;
});

describe("fetchProducts", () => {
  it("calls the public catalog route with the API's defaults applied", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(PAGE));
    vi.stubGlobal("fetch", fetchMock);

    await fetchProducts();

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://api.test/v1/products?sort=newest&limit=24&locale=es",
    );
  });

  it("passes filters, sort, locale and the pagination cursor", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(PAGE));
    vi.stubGlobal("fetch", fetchMock);

    await fetchProducts({
      category: "recovery",
      search: "creatine",
      sort: "best_selling",
      cursor: "3f1a5f4e-1c2b-4f6a-9d3e-2b7c8a9d0e11",
      limit: 8,
      locale: "en",
    });

    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(Object.fromEntries(url.searchParams)).toEqual({
      category: "recovery",
      search: "creatine",
      sort: "best_selling",
      cursor: "3f1a5f4e-1c2b-4f6a-9d3e-2b7c8a9d0e11",
      limit: "8",
      locale: "en",
    });
  });

  it("REJECTS a sort mode the API does not implement, before spending a request", async () => {
    // `popularity` is not one of the API's sort modes. Sending it would be a
    // 400; the strict outgoing schema catches it here, where the stack trace
    // points at the call site rather than at a response handler.
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(PAGE));
    vi.stubGlobal("fetch", fetchMock);

    // The cast is deliberate: the type system already forbids this value, and
    // the point is to prove the RUNTIME guard also exists, for callers reached
    // through untyped data such as a search-param object.
    await expect(
      fetchProducts({ sort: "popularity" } as unknown as ProductListOptions),
    ).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("REFUSES to smuggle a privileged filter into the public query", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(PAGE));
    vi.stubGlobal("fetch", fetchMock);

    // `status` and `includeDeleted` are absent from the public query schema, so
    // a draft product is unreachable by construction rather than by a check.
    await expect(
      fetchProducts({ status: "DRAFT" } as unknown as ProductListOptions),
    ).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("caches on the products tag so a catalog write invalidates it", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(PAGE));
    vi.stubGlobal("fetch", fetchMock);

    await fetchProducts();

    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      next: { revalidate: 60, tags: ["products"] },
    });
  });

  it("returns the cursor envelope, not a bare array", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ items: [PRODUCT], nextCursor: "next-id", hasMore: true })),
    );

    const page = await fetchProducts();

    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toBe("next-id");
    expect(page.items).toHaveLength(1);
  });

  it("REJECTS a product carrying private stock figures", async () => {
    // If the API ever regressed to serving the wide inventory shape, this client
    // must refuse it rather than ship sell-through data into a browser bundle.
    const leaky = {
      ...PRODUCT,
      variants: [
        {
          ...PRODUCT.variants[0],
          inventory: {
            ...PRODUCT.variants[0]?.inventory,
            onHand: 210,
            reserved: 48,
            lowStockThreshold: 5,
          },
        },
      ],
    };
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ ...PAGE, items: [leaky] })));

    await expect(fetchProducts()).rejects.toThrow();
  });
});

describe("fetchProductBySlug", () => {
  it("requests the detail route", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(PRODUCT));
    vi.stubGlobal("fetch", fetchMock);

    const product = await fetchProductBySlug("creatine-monohydrate");

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://api.test/v1/products/creatine-monohydrate",
    );
    expect(product?.slug).toBe("creatine-monohydrate");
  });

  it("returns null for a product that does not exist", async () => {
    // The detail page's job on a 404 is `notFound()`. Forcing every caller to
    // try/catch to reach it turns a routine outcome into exception control flow.
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({}, 404)));

    await expect(fetchProductBySlug("nope-nope")).resolves.toBeNull();
  });

  it("THROWS on a 500 — an outage must not render as 'product not found'", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({}, 500)));

    await expect(fetchProductBySlug("creatine-monohydrate")).rejects.toThrow();
  });

  it("does not spend a request on a slug that cannot exist", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(PRODUCT));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchProductBySlug("../../admin")).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("fetchProductPackComponents", () => {
  it("requests the pack's resolved components, mirroring fetchProductAddOns", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(PACK_COMPONENT_PAGE));
    vi.stubGlobal("fetch", fetchMock);

    const items = await fetchProductPackComponents("pack-recuperacion");

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://api.test/v1/products/pack-recuperacion/pack-components",
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.product.slug).toBe("creatine-monohydrate");
    // The pinned variant travels with each component — never left for the
    // caller to guess.
    expect(items[0]?.variantId).toBe(PRODUCT.variants[0]?.id);
  });

  it("caches on the products tag, same as every other catalog read", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(PACK_COMPONENT_PAGE));
    vi.stubGlobal("fetch", fetchMock);

    await fetchProductPackComponents("pack-recuperacion");

    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      next: { revalidate: 60, tags: ["products"] },
    });
  });
});

describe("fetchCategories", () => {
  it("returns the items and caches on the categories tag", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse({ items: [CATEGORY] }));
    vi.stubGlobal("fetch", fetchMock);

    const categories = await fetchCategories({ locale: "en" });

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.test/v1/categories?locale=en");
    // Tagged `categories`, not `products`: assigning a product to a category
    // changes this list without changing any product page.
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      next: { revalidate: 60, tags: ["categories"] },
    });
    expect(categories).toEqual([CATEGORY]);
  });

  it("carries every locale's name so a language switch needs no refetch", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ items: [CATEGORY] })));

    const categories = await fetchCategories();

    expect(categories[0]?.name).toEqual({ es: "Recuperación", en: "Recovery" });
  });
});

describe("fetchAllProducts", () => {
  /**
   * A cursor is `idSchema` — a UUID — and the outgoing query is validated before
   * the request leaves, so an opaque-looking "cursor-2" is rejected here rather
   * than by the API.
   */
  const CURSOR = "9b7d3a12-4c5e-4f60-8a1b-2c3d4e5f6071";

  /** A page of the paginated envelope, with a distinct slug per page. */
  function pageOf(slug: string, nextCursor: string | null) {
    return {
      items: [{ ...PRODUCT, slug }],
      nextCursor,
      hasMore: nextCursor !== null,
    };
  }

  it("follows nextCursor to exhaustion instead of taking the first page", async () => {
    // `generateStaticParams` and `sitemap.ts` both need the WHOLE catalog. Both
    // previously called `fetchProducts({ limit: 100 })` and silently truncated:
    // product 101 was neither pre-rendered nor listed, with nothing failing.
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(pageOf("page-1", CURSOR)))
      .mockResolvedValueOnce(jsonResponse(pageOf("page-2", null)));
    vi.stubGlobal("fetch", fetchMock);

    const products = await fetchAllProducts();

    expect(products.map((product) => product.slug)).toEqual(["page-1", "page-2"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // Every page asks for the API's ceiling — this runs at BUILD time, so the
    // round trips are the cost worth minimising, not the payload size.
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("limit=100");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain(`cursor=${CURSOR}`);
  });

  it("stops on a hasMore:true with a NULL cursor rather than looping forever", async () => {
    // A server bug of that shape would otherwise re-request page one until the
    // build ran out of memory.
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse({ items: [PRODUCT], nextCursor: null, hasMore: true }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await fetchAllProducts();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("passes a category filter through to every page", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(pageOf("bundle", null)));
    vi.stubGlobal("fetch", fetchMock);

    await fetchAllProducts({ category: "bundles" });

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("category=bundles");
  });

  it("propagates a failure rather than returning a short catalog", async () => {
    // A partial catalog that looks complete is the outcome this whole function
    // exists to prevent; the CALLER decides whether to degrade.
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ error: "nope" }, 500)));

    await expect(fetchAllProducts()).rejects.toThrow();
  });
});
