import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { publicProductSchema, type PublicProduct } from "@nexum/contracts";

/**
 * The catalog index reads `GET /v1/products` through the typed client.
 *
 * These tests assert the WIRING — which query the page asks for and what it does
 * with the answer — not the grid's rendering, which has its own suite. The API
 * client is mocked at the module boundary (`@/lib/api`), the same seam the old
 * suite used for `@/lib/wp/store-api`.
 */

const { fetchProducts, fetchCategories, fetchAllProducts } = vi.hoisted(() => ({
  fetchProducts: vi.fn(),
  fetchCategories: vi.fn(),
  fetchAllProducts: vi.fn(),
}));

vi.mock("@/lib/api", () => ({ fetchProducts, fetchCategories, fetchAllProducts }));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  // Echoes interpolation values so a heading that carries the search term can
  // be asserted without loading the real catalogue.
  getTranslations: vi.fn(async () => (key: string, values?: Record<string, string>) =>
    values === undefined ? key : `${key}:${JSON.stringify(values)}`,
  ),
}));

vi.mock("@/components/product-catalog", async () => {
  const { useState } = await import("react");
  return {
    /**
     * Seeds its product list into state ONCE, exactly as the real component
     * does — so a soft navigation that re-renders the page with new props only
     * shows the new products if the page remounts the catalog.
     */
    ProductCatalog: ({
      initialProducts,
      initialCursor,
      initialHasMore,
      sort,
      categories,
      initialCategory,
      pageSize,
      initialSearch,
    }: {
      initialProducts: ReadonlyArray<{ slug: string }>;
      initialCursor: string | null;
      initialHasMore: boolean;
      sort: string;
      categories?: ReadonlyArray<{ slug: string }>;
      initialCategory?: string;
      pageSize?: number;
      initialSearch?: string;
    }) => {
      const [products] = useState(initialProducts);
      return (
        <div
          data-testid="grid"
          data-cursor={initialCursor ?? ""}
          data-has-more={String(initialHasMore)}
          data-sort={sort}
          data-categories={(categories ?? []).map((entry) => entry.slug).join(",")}
          data-initial-category={initialCategory ?? ""}
          data-page-size={pageSize === undefined ? "" : String(pageSize)}
          data-initial-search={initialSearch ?? ""}
        >
          {products.map((product) => (
            <span key={product.slug}>{product.slug}</span>
          ))}
        </div>
      );
    },
  };
});

import ProductsPage, { generateMetadata, revalidate } from "./page";

const ISO = "2026-01-01T00:00:00.000Z";

/**
 * Fixtures go through the contract's own parser rather than being cast into
 * shape. A fixture that drifts from `publicProductSchema` fails here instead of
 * teaching the page to accept a payload the API cannot send — and it is also how
 * the branded `Minor` price fields are minted without a cast.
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
          net: 2851,
          tax: 599,
          gross: 3450,
          compareAtGross: null,
          taxRateBps: 2100,
        },
        weightGrams: 100,
        inventory: { variantId, available: 5, allowBackorder: false },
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

/**
 * The props Next hands the page. `searchParams` is a promise of the RAW query —
 * `string | string[] | undefined` per key — so the tests feed the page exactly
 * the shape a browser produces, including the repeated-parameter array.
 */
function props(locale: string, searchParams: Record<string, string | string[] | undefined> = {}) {
  return {
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(searchParams),
  };
}

function makeCategory(slug: string, name: string, productCount: number) {
  return {
    id: uuid(),
    slug,
    name: { es: name, en: name },
    sortOrder: 0,
    productCount,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchCategories.mockResolvedValue([]);
  fetchAllProducts.mockResolvedValue([]);
});

describe("ProductsPage", () => {
  it("keeps the 60-second ISR window the Woo-backed page had", () => {
    expect(revalidate).toBe(60);
  });

  it("asks the API for the manually-ordered page in the active locale", async () => {
    fetchProducts.mockResolvedValue(page([]));

    render(await ProductsPage(props("en")));

    // `sort: "manual"` tiebreaks on locale-dependent name ordering on the
    // API, so the locale is part of the QUERY, not merely of the render.
    expect(fetchProducts).toHaveBeenCalledWith({ sort: "manual", limit: 24, locale: "en", kind: "SIMPLE" });
  });

  it("falls back to the default locale for an unroutable segment", async () => {
    fetchProducts.mockResolvedValue(page([]));

    // "de" is not a served language (fr and nl are); the default is English
    // since November 2026 (NX-05).
    render(await ProductsPage(props("de")));

    expect(fetchProducts).toHaveBeenCalledWith({ sort: "manual", limit: 24, locale: "en", kind: "SIMPLE" });
  });

  it("renders every product the API returned", async () => {
    fetchProducts.mockResolvedValue(
      page([makeProduct("creatine", "Creatina"), makeProduct("omega", "Omega-3")]),
    );

    render(await ProductsPage(props("es")));

    expect(screen.getByText("creatine")).toBeInTheDocument();
    expect(screen.getByText("omega")).toBeInTheDocument();
  });

  it("does not swallow an API failure — the page has no partial state to show", async () => {
    fetchProducts.mockRejectedValue(new Error("upstream down"));

    await expect(ProductsPage(props("es"))).rejects.toThrow("upstream down");
  });

  it("hands the pagination cursor on so page two is reachable at all", async () => {
    // The previous version asked for the API's 100-row ceiling and threw
    // `hasMore` away, so product 101 did not exist as far as the catalog was
    // concerned — with no error anywhere.
    fetchProducts.mockResolvedValue({
      items: [makeProduct("creatine", "Creatina")],
      nextCursor: "cursor-2",
      hasMore: true,
    });

    render(await ProductsPage(props("es")));

    const grid = screen.getByTestId("grid");
    expect(grid).toHaveAttribute("data-cursor", "cursor-2");
    expect(grid).toHaveAttribute("data-has-more", "true");
    // The sort travels with the cursor: page two must be ordered like page one.
    expect(grid).toHaveAttribute("data-sort", "manual");
  });

  it("hands down the CANONICAL category list, not the categories on page one", async () => {
    // The filter pills used to be derived from the products currently loaded, so
    // on a catalog larger than one page a pill could only ever reveal the members
    // of its category that happened to fall inside the first 24 rows. The list
    // comes from `GET /v1/categories` for that reason — and the page size travels
    // with it so a re-query asks for the same window the server rendered.
    fetchProducts.mockResolvedValue(page([makeProduct("creatine", "Creatina")]));
    fetchCategories.mockResolvedValue([
      makeCategory("peptides", "Péptidos", 40),
      makeCategory("bundles", "Packs", 3),
    ]);

    render(await ProductsPage(props("es")));

    expect(fetchCategories).toHaveBeenCalledWith({ locale: "es" });
    const grid = screen.getByTestId("grid");
    expect(grid).toHaveAttribute("data-categories", "peptides,bundles");
    expect(grid).toHaveAttribute("data-page-size", "24");
  });

  it("applies `?category=` to the SERVER query, not merely to the pills", async () => {
    // The home page has linked here as `/products?category=<slug>` all along and
    // nothing read it: every chip landed on the unfiltered catalog with the "all"
    // pill lit. Filtering on the server is what makes the filtered view appear in
    // the HTML — indexable, flash-free and working with JavaScript off.
    fetchProducts.mockResolvedValue(page([makeProduct("magnesium", "Magnesio")]));
    fetchCategories.mockResolvedValue([makeCategory("recuperacion", "Recuperación", 4)]);

    render(await ProductsPage(props("es", { category: "recuperacion" })));

    expect(fetchProducts).toHaveBeenCalledWith({
      sort: "manual",
      limit: 24,
      locale: "es",
      category: "recuperacion",
    });
    expect(screen.getByTestId("grid")).toHaveAttribute("data-initial-category", "recuperacion");
  });

  it("keeps packs out of the unfiltered 'all' view, as the client asked", async () => {
    render(await ProductsPage(props("es")));

    expect(fetchProducts).toHaveBeenCalledWith(expect.objectContaining({ kind: "SIMPLE" }));
  });

  it("ignores a malformed category rather than spending a request on it", async () => {
    // `slugSchema` is the API's own route-param validator, so anything it
    // rejects here would have been a 400 there.
    fetchProducts.mockResolvedValue(page([makeProduct("creatine", "Creatina")]));
    fetchCategories.mockResolvedValue([makeCategory("peptides", "Péptidos", 4)]);

    render(await ProductsPage(props("es", { category: "../../etc/passwd" })));

    expect(fetchProducts).toHaveBeenCalledTimes(1);
    expect(fetchProducts).toHaveBeenCalledWith({ sort: "manual", limit: 24, locale: "es", kind: "SIMPLE" });
    expect(screen.getByTestId("grid")).toHaveAttribute("data-initial-category", "");
  });

  it("ignores a REPEATED `?category=` instead of picking one of them", async () => {
    // A repeated parameter arrives as an array. Silently taking the first element
    // answers a question the URL did not ask.
    fetchProducts.mockResolvedValue(page([makeProduct("creatine", "Creatina")]));
    fetchCategories.mockResolvedValue([makeCategory("peptides", "Péptidos", 4)]);

    render(await ProductsPage(props("es", { category: ["peptides", "bundles"] })));

    expect(fetchProducts).toHaveBeenCalledWith({ sort: "manual", limit: 24, locale: "es", kind: "SIMPLE" });
  });

  it("falls back to the whole catalog for a slug no category has", async () => {
    // A stale bookmark. The API answers an unknown slug with an empty page, and
    // rendering that under an "all" pill tells a shopper the store is empty.
    fetchProducts
      .mockResolvedValueOnce(page([]))
      .mockResolvedValueOnce(page([makeProduct("creatine", "Creatina")]));
    fetchCategories.mockResolvedValue([makeCategory("peptides", "Péptidos", 4)]);

    render(await ProductsPage(props("es", { category: "discontinued" })));

    expect(fetchProducts).toHaveBeenLastCalledWith({ sort: "manual", limit: 24, locale: "es", kind: "SIMPLE" });
    expect(screen.getByText("creatine")).toBeInTheDocument();
    expect(screen.getByTestId("grid")).toHaveAttribute("data-initial-category", "");
  });

  it("does not re-query when the requested category IS canonical", async () => {
    // The fallback above must stay on the rare path: a second full page fetch on
    // every filtered view would double the load of the most linked-to URL there is.
    fetchProducts.mockResolvedValue(page([makeProduct("creatine", "Creatina")]));
    fetchCategories.mockResolvedValue([makeCategory("peptides", "Péptidos", 4)]);

    render(await ProductsPage(props("es", { category: "peptides" })));

    expect(fetchProducts).toHaveBeenCalledTimes(1);
  });

  it("applies `?q=` to the SERVER query, and hands it to the catalog as the initial search", async () => {
    fetchProducts.mockResolvedValue(page([makeProduct("bpc-157", "BPC-157")]));

    render(await ProductsPage(props("es", { q: "bpc-157" })));

    expect(fetchProducts).toHaveBeenCalledWith({
      sort: "manual",
      limit: 24,
      locale: "es",
      search: "bpc-157",
    });
    expect(screen.getByTestId("grid")).toHaveAttribute("data-initial-search", "bpc-157");
  });

  it("shows the NEW results when a search re-renders the page in place", async () => {
    // The header search is a soft navigation to this same route: React reuses
    // the page tree, so the catalog must be remounted for the new results.
    fetchProducts.mockResolvedValueOnce(page([makeProduct("bpc-157", "BPC-157")]));
    const view = render(await ProductsPage(props("es")));
    expect(screen.getByText("bpc-157")).toBeInTheDocument();

    fetchProducts.mockResolvedValueOnce(page([makeProduct("reta", "RETA")]));
    view.rerender(await ProductsPage(props("es", { q: "reta" })));

    expect(screen.getByText("reta")).toBeInTheDocument();
    expect(screen.queryByText("bpc-157")).not.toBeInTheDocument();
  });

  it("trims a search term before sending it", async () => {
    fetchProducts.mockResolvedValue(page([]));

    render(await ProductsPage(props("es", { q: "  bpc-157  " })));

    expect(fetchProducts).toHaveBeenCalledWith({
      sort: "manual",
      limit: 24,
      locale: "es",
      search: "bpc-157",
    });
  });

  it("ignores a search term over the API's 120-character limit", async () => {
    fetchProducts.mockResolvedValue(page([]));

    render(await ProductsPage(props("es", { q: "x".repeat(121) })));

    expect(fetchProducts).toHaveBeenCalledWith({ sort: "manual", limit: 24, locale: "es", kind: "SIMPLE" });
    expect(screen.getByTestId("grid")).toHaveAttribute("data-initial-search", "");
  });

  it("heads a search with the translated results line carrying the term", async () => {
    fetchProducts.mockResolvedValue(page([makeProduct("reta", "RETA")]));

    render(await ProductsPage(props("es", { q: " reta " })));

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      'resultsForQuery:{"query":"reta"}',
    );
  });

  it("keeps the catalogue heading when no search is active", async () => {
    fetchProducts.mockResolvedValue(page([]));

    render(await ProductsPage(props("es")));

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("heading");
  });

  it("ignores a one-character term the API would ignore too, so the heading never claims a search that did not run", async () => {
    fetchProducts.mockResolvedValue(page([]));

    render(await ProductsPage(props("es", { q: "r" })));

    expect(fetchProducts).toHaveBeenCalledWith({ sort: "manual", limit: 24, locale: "es", kind: "SIMPLE" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("heading");
    expect(screen.getByTestId("grid")).toHaveAttribute("data-initial-search", "");
  });

  it("ignores a REPEATED `?q=` instead of picking one of them", async () => {
    fetchProducts.mockResolvedValue(page([]));

    render(await ProductsPage(props("es", { q: ["bpc-157", "tb-500"] })));

    expect(fetchProducts).toHaveBeenCalledWith({ sort: "manual", limit: 24, locale: "es", kind: "SIMPLE" });
  });

  it("combines `?q=` and `?category=` in the same query", async () => {
    fetchProducts.mockResolvedValue(page([]));
    fetchCategories.mockResolvedValue([makeCategory("peptides", "Péptidos", 4)]);

    render(await ProductsPage(props("es", { q: "bpc-157", category: "peptides" })));

    expect(fetchProducts).toHaveBeenCalledWith({
      sort: "manual",
      limit: 24,
      locale: "es",
      search: "bpc-157",
      category: "peptides",
    });
  });

  it("lists every product A–Z as plain links on the unfiltered catalog", async () => {
    fetchProducts.mockResolvedValue(page([]));
    fetchAllProducts.mockResolvedValue([
      makeProduct("tirzepatida", "Tirzepatida"),
      makeProduct("bpc-157", "BPC-157"),
    ]);

    render(await ProductsPage(props("es")));

    const links = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(links).toEqual(["/products/bpc-157", "/products/tirzepatida"]);
  });

  it("leaves the A–Z index out of a search, and survives a failed read", async () => {
    fetchProducts.mockResolvedValue(page([]));
    render(await ProductsPage(props("es", { q: "bpc-157" })));
    expect(fetchAllProducts).not.toHaveBeenCalled();

    fetchAllProducts.mockRejectedValue(new Error("API down"));
    render(await ProductsPage(props("es")));
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("désigne la catégorie publiée comme adresse de référence du filtre", async () => {
    fetchCategories.mockResolvedValue([makeCategory("peptides", "Péptidos", 4)]);
    const metadata = await generateMetadata({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve({ category: "peptides" }) });
    expect(String(metadata.alternates?.canonical)).toMatch(/\/es\/categories\/peptides$/);
  });

  it("réserve la recherche interne au visiteur et garde les liens explorables", async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ locale: "en" }), searchParams: Promise.resolve({ q: "reta" }) });
    expect(metadata.robots).toEqual({ index: false, follow: true });
    expect(metadata.alternates).toBeNull();
  });

  it("titles the page from the translated catalog namespace", async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ locale: "es" }), searchParams: Promise.resolve({}) });
    expect(metadata.title).toBe("title");
    // WordPress used to emit hreflang; nothing did after the cutover, and a
    // bilingual store without it gets its two languages treated as duplicates.
    //
    // Read per key rather than `toMatchObject` with `expect.stringContaining`:
    // that matcher is typed `any`, and the repo-wide no-`any` rule catches it
    // here exactly as it would in application code.
    const languages = metadata.alternates?.languages;
    expect(String(languages?.["es"])).toContain("/es/products");
    expect(String(languages?.["en"])).toMatch(/\/products$/);
    expect(String(languages?.["en"])).not.toContain("/en/");
  });
});
