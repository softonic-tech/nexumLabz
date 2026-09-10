import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { publicProductSchema, type PublicProduct } from "@nexum/contracts";

/**
 * The bundles page reads `GET /v1/products?category=bundles` through the typed
 * client.
 *
 * The behaviour worth protecting is the one that changed: category membership is
 * now a QUERY the API answers, not a `.filter()` the render performs over the
 * whole catalog. A regression to client-side filtering would still render the
 * right products in a 3-product seed and would still pass a test that only
 * checked the output — so these assert the request, not just the response.
 *
 * The client is mocked at the module boundary (`@/lib/api`), the same seam the
 * catalog index's suite uses.
 */

const { fetchProducts } = vi.hoisted(() => ({ fetchProducts: vi.fn() }));

vi.mock("@/lib/api", () => ({ fetchProducts }));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/components/product-catalog", () => ({
  ProductCatalog: ({
    initialProducts,
    showFilters,
    category,
    pageSize,
  }: {
    initialProducts: ReadonlyArray<{ slug: string }>;
    showFilters?: boolean;
    category?: string;
    pageSize?: number;
  }) => (
    <div
      data-testid="grid"
      data-show-filters={String(showFilters)}
      data-category={category ?? ""}
      data-page-size={pageSize === undefined ? "" : String(pageSize)}
    >
      {initialProducts.map((product) => (
        <span key={product.slug}>{product.slug}</span>
      ))}
    </div>
  ),
}));

import BundlesPage, { generateMetadata, revalidate } from "./page";

const ISO = "2026-01-01T00:00:00.000Z";

/**
 * Fixtures go through the contract's own parser rather than being cast into
 * shape, so a fixture that drifts from `publicProductSchema` fails here instead
 * of teaching the page to accept a payload the API cannot send.
 */
let nextId = 0;

function uuid(): string {
  nextId += 1;
  return `00000000-0000-4000-8000-${String(nextId).padStart(12, "0")}`;
}

function makeProduct(slug: string, name: string): PublicProduct {
  const productId = uuid();
  const variantId = uuid();
  return publicProductSchema.parse({
    id: productId,
    slug,
    status: "ACTIVE",
    taxClass: "STANDARD",
    translations: [
      { locale: "es", name, shortDescription: "", description: "" },
      { locale: "en", name, shortDescription: "", description: "" },
    ],
    variants: [
      {
        id: variantId,
        productId,
        sku: `SKU-${slug}`,
        name: null,
        options: {},
        price: {
          currency: "EUR",
          net: 4132,
          tax: 868,
          gross: 5000,
          compareAtGross: null,
          taxRateBps: 2100,
        },
        weightGrams: 300,
        inventory: { variantId, available: 4, allowBackorder: false },
        batch: null,
        image: null,
        isActive: true,
        version: 0,
      },
    ],
    media: [],
    categories: [],
    restrictedCountries: [],
    createdAt: ISO,
    updatedAt: ISO,
    deletedAt: null,
  });
}

function page(items: PublicProduct[]) {
  return { items, nextCursor: null, hasMore: false };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("BundlesPage", () => {
  it("keeps the 60-second ISR window the Woo-backed page had", () => {
    expect(revalidate).toBe(60);
  });

  it("filters bundles with a category QUERY, not in the render", async () => {
    fetchProducts.mockResolvedValue(page([]));

    render(await BundlesPage({ params: Promise.resolve({ locale: "es" }) }));

    // The Woo version fetched the whole catalog and filtered client-side. If
    // `category` ever disappears from this call the page silently starts paying
    // for the entire catalog again, and this is the only place that notices.
    expect(fetchProducts).toHaveBeenCalledWith({
      category: "bundles",
      limit: 24,
      locale: "es",
    });
  });

  it("asks in the active locale", async () => {
    fetchProducts.mockResolvedValue(page([]));

    render(await BundlesPage({ params: Promise.resolve({ locale: "en" }) }));

    expect(fetchProducts).toHaveBeenCalledWith({
      category: "bundles",
      limit: 24,
      locale: "en",
    });
  });

  it("falls back to the default locale for an unroutable segment", async () => {
    fetchProducts.mockResolvedValue(page([]));

    render(await BundlesPage({ params: Promise.resolve({ locale: "fr" }) }));

    expect(fetchProducts).toHaveBeenCalledWith({
      category: "bundles",
      limit: 24,
      locale: "es",
    });
  });

  it("renders every bundle the API returned", async () => {
    fetchProducts.mockResolvedValue(
      page([makeProduct("recovery-stack", "Pack recuperación")]),
    );

    render(await BundlesPage({ params: Promise.resolve({ locale: "es" }) }));

    expect(screen.getByText("recovery-stack")).toBeInTheDocument();
  });

  it("suppresses the grid's category filter — every product here shares one category", async () => {
    fetchProducts.mockResolvedValue(page([makeProduct("recovery-stack", "Pack")]));

    render(await BundlesPage({ params: Promise.resolve({ locale: "es" }) }));

    expect(screen.getByTestId("grid")).toHaveAttribute("data-show-filters", "false");
  });

  it("scopes the load-more request to bundles, not to the whole catalog", async () => {
    // Without the category prop, page two of "bundles" would page into every
    // product in the store — the exact client-side-filtering behaviour this page
    // was rewritten to remove.
    fetchProducts.mockResolvedValue(page([makeProduct("recovery-stack", "Pack")]));

    render(await BundlesPage({ params: Promise.resolve({ locale: "es" }) }));

    expect(screen.getByTestId("grid")).toHaveAttribute("data-category", "bundles");
  });

  it("hands down the page size it fetched with, so a re-query asks for the same window", async () => {
    // Latent while the pills are suppressed — only `selectCategory` reads it —
    // but a page that fetched 24 rows and told the catalog nothing would fall
    // back to the API's own default the moment filters were turned on here.
    fetchProducts.mockResolvedValue(page([makeProduct("recovery-stack", "Pack")]));

    render(await BundlesPage({ params: Promise.resolve({ locale: "es" }) }));

    expect(screen.getByTestId("grid")).toHaveAttribute("data-page-size", "24");
  });

  it("renders the translated empty state when the store has no bundles", async () => {
    fetchProducts.mockResolvedValue(page([]));

    render(await BundlesPage({ params: Promise.resolve({ locale: "es" }) }));

    expect(screen.queryByTestId("grid")).not.toBeInTheDocument();
    expect(screen.getByText("empty")).toBeInTheDocument();
  });

  it("does not swallow an API failure into the empty state", async () => {
    // The Woo version caught everything into `bundles = []`, so an unreachable
    // backend rendered "being restocked" with a 200 — a lie a crawler indexes.
    fetchProducts.mockRejectedValue(new Error("upstream down"));

    await expect(
      BundlesPage({ params: Promise.resolve({ locale: "es" }) }),
    ).rejects.toThrow("upstream down");
  });

  it("titles the page from the translated bundles namespace", async () => {
    await expect(
      generateMetadata({ params: Promise.resolve({ locale: "es" }) }),
    ).resolves.toEqual({ title: "title" });
  });
});
