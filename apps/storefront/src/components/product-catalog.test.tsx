import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { categoryListItemSchema, type CategoryListItem } from "@nexum/contracts";
import { ProductCatalog } from "@/components/product-catalog";
import { buildProduct, buildVariant, fixtureId } from "@/test/catalog-fixtures";
import esMessages from "../../messages/es.json";

/**
 * Cursor paging on the catalog index.
 *
 * The behaviour being protected is the one whose absence was invisible: the
 * previous catalog asked for the API's 100-row ceiling and discarded `hasMore`,
 * so product 101 did not exist as far as a shopper was concerned — no error, no
 * warning, no failing test.
 */

const { fetchProducts } = vi.hoisted(() => ({ fetchProducts: vi.fn() }));
vi.mock("@/lib/api", () => ({ fetchProducts }));

/** A category as `GET /v1/categories` returns it. */
function category(slug: string, es: string, en: string): CategoryListItem {
  return categoryListItemSchema.parse({
    id: fixtureId(CATEGORY_ID_SLOT[slug] ?? 2),
    slug,
    name: { es, en },
    sortOrder: 0,
    productCount: 12,
  });
}

const CATEGORY_ID_SLOT: Readonly<Record<string, number>> = { peptides: 2, sarms: 3 };

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...p}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

// Every card now renders `QuickAddButton`, a client component that reads the
// cart — mocked so this suite stays about the CATALOG's own paging logic.
vi.mock("@/components/cart-provider", () => ({
  useCart: () => ({ add: vi.fn(async () => {}) }),
  MAX_LINE_QUANTITY: 99,
}));

/**
 * A DISTINCT id per slug.
 *
 * `buildProduct` defaults every product to `fixtureId(0)`, so page one and page
 * two were built with the same id and React logged a duplicate-key warning on
 * every paging test. The component is right — it concatenates pages without
 * de-duplicating, deliberately, so that an API which re-sent a row across a
 * cursor boundary would be VISIBLE rather than silently merged away. The warning
 * was the fixture's fault, and leaving it there trains the reader to ignore the
 * one line of stderr that would be the genuine symptom.
 *
 * The slot map is explicit rather than a counter so the same slug always yields
 * the same id no matter which test ran first.
 */
const PRODUCT_ID_SLOT: Readonly<Record<string, number>> = {
  creatine: 0,
  "omega-3": 1,
  magnesium: 4,
  zinc: 5,
};

function product(slug: string, name: string) {
  const slot = PRODUCT_ID_SLOT[slug];
  if (slot === undefined) {
    throw new Error(`No fixture id slot for "${slug}" — add one, or two pages will collide.`);
  }
  return buildProduct({
    id: fixtureId(slot),
    slug,
    translations: [
      { locale: "es", name },
      { locale: "en", name },
    ],
    variants: [buildVariant({ sku: `SKU-${slug}`, productId: fixtureId(slot) })],
  });
}

function renderCatalog(props: Partial<React.ComponentProps<typeof ProductCatalog>> = {}) {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <ProductCatalog
        initialProducts={[product("creatine", "Creatina")]}
        initialCursor="cursor-2"
        initialHasMore
        sort="name"
        {...props}
      />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  fetchProducts.mockReset();
});

describe("ProductCatalog", () => {
  it("renders the server-supplied first page without fetching anything", () => {
    renderCatalog();
    expect(screen.getByText("Creatina")).toBeInTheDocument();
    // The first page arrives in the HTML, so the page is indexable and has no
    // loading state on first paint.
    expect(fetchProducts).not.toHaveBeenCalled();
  });

  it("hides the control when the API says there is nothing more", () => {
    renderCatalog({ initialCursor: null, initialHasMore: false });
    expect(screen.queryByRole("button", { name: "Ver más productos" })).not.toBeInTheDocument();
  });

  it("passes the OPAQUE cursor and the same sort back to the API", async () => {
    fetchProducts.mockResolvedValue({
      items: [product("omega-3", "Omega-3")],
      nextCursor: null,
      hasMore: false,
    });
    renderCatalog();

    await userEvent.click(screen.getByRole("button", { name: "Ver más productos" }));

    // The sort travels with the cursor: page two ordered differently from page
    // one is a list that repeats and skips rows.
    expect(fetchProducts).toHaveBeenCalledWith({
      sort: "name",
      locale: "es",
      cursor: "cursor-2",
      kind: "SIMPLE",
    });
    expect(await screen.findByText("Omega-3")).toBeInTheDocument();
    expect(screen.getByText("Creatina")).toBeInTheDocument();
  });

  it("keeps a category scope so 'load more' cannot page into the whole catalog", async () => {
    fetchProducts.mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
    renderCatalog({ category: "bundles", showFilters: false });

    await userEvent.click(screen.getByRole("button", { name: "Ver más productos" }));

    expect(fetchProducts).toHaveBeenCalledWith({
      sort: "name",
      locale: "es",
      cursor: "cursor-2",
      category: "bundles",
    });
  });

  it("stops offering more pages once the cursor runs out", async () => {
    fetchProducts.mockResolvedValue({
      items: [product("omega-3", "Omega-3")],
      nextCursor: null,
      hasMore: false,
    });
    renderCatalog();

    await userEvent.click(screen.getByRole("button", { name: "Ver más productos" }));

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Ver más productos" })).not.toBeInTheDocument(),
    );
  });

  it("refuses to page on a `hasMore: true` with a null cursor", async () => {
    // A server that claims more pages but hands back no cursor would otherwise
    // re-request page one forever.
    fetchProducts.mockResolvedValue({
      items: [product("omega-3", "Omega-3")],
      nextCursor: null,
      hasMore: true,
    });
    renderCatalog();

    await userEvent.click(screen.getByRole("button", { name: "Ver más productos" }));

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Ver más productos" })).not.toBeInTheDocument(),
    );
  });

  it("keeps the loaded products on screen when a later page fails", async () => {
    // Replacing a working grid with an error page because page three failed is
    // a worse outcome than a retryable message under it.
    fetchProducts.mockRejectedValue(new Error("upstream down"));
    renderCatalog();

    await userEvent.click(screen.getByRole("button", { name: "Ver más productos" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No se pudieron cargar más productos.",
    );
    expect(screen.getByText("Creatina")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ver más productos" })).toBeInTheDocument();
  });

  it("renders a translated empty state rather than a bare grid", () => {
    renderCatalog({ initialProducts: [], initialCursor: null, initialHasMore: false });
    expect(screen.getByText("No hay productos disponibles ahora mismo.")).toBeInTheDocument();
  });

  it("renders a search-specific empty state when a query found nothing", () => {
    // Distinct from the generic empty state above: a shopper who searched and
    // got nothing needs to know THAT is what happened, not that the shop has
    // no products at all.
    renderCatalog({
      initialProducts: [],
      initialCursor: null,
      initialHasMore: false,
      initialSearch: "xyzzy",
    });
    expect(screen.getByText("No hay resultados para «xyzzy».")).toBeInTheDocument();
    expect(
      screen.queryByText("No hay productos disponibles ahora mismo."),
    ).not.toBeInTheDocument();
  });

  it("carries the active search term into 'load more', so paging cannot drop it", async () => {
    fetchProducts.mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
    renderCatalog({ initialSearch: "bpc-157" });

    await userEvent.click(screen.getByRole("button", { name: "Ver más productos" }));

    expect(fetchProducts).toHaveBeenCalledWith({
      sort: "name",
      locale: "es",
      cursor: "cursor-2",
      search: "bpc-157",
    });
  });

  it("does not collide React keys across a page boundary", async () => {
    // The component concatenates pages WITHOUT de-duplicating by id, on purpose:
    // an API that re-sent a row across a cursor boundary must be visible, not
    // silently merged away. React's duplicate-key warning is therefore the
    // symptom to watch for — so it must not also be routine test noise.
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    fetchProducts.mockResolvedValue({
      items: [product("omega-3", "Omega-3")],
      nextCursor: null,
      hasMore: false,
    });
    renderCatalog();

    await userEvent.click(screen.getByRole("button", { name: "Ver más productos" }));
    await screen.findByText("Omega-3");

    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });
});

/**
 * The category filter.
 *
 * The pills used to live in `<ProductGrid>` and narrow the rows already loaded.
 * Over a paginated catalog that is a lie by omission: with 24 of 200 rows in
 * hand, a pill showed only the members of its category that happened to be in
 * those 24, under a "load more" button labelled for the whole catalog.
 */
describe("ProductCatalog category filter", () => {
  const CATEGORIES = [
    category("peptides", "Péptidos", "Peptides"),
    category("sarms", "SARMs", "SARMs"),
  ];

  function renderFiltered(props: Partial<React.ComponentProps<typeof ProductCatalog>> = {}) {
    return renderCatalog({ categories: CATEGORIES, pageSize: 24, ...props });
  }

  it("re-queries the API for a category instead of filtering the loaded page", async () => {
    fetchProducts.mockResolvedValue({
      items: [product("omega-3", "Omega-3")],
      nextCursor: null,
      hasMore: false,
    });
    renderFiltered();

    await userEvent.click(screen.getByRole("button", { name: "Péptidos" }));

    // NO CURSOR: a cursor only means something inside the query that produced
    // it. The page size travels instead, so the first page of the filtered
    // query is the same size as the one the server rendered.
    expect(fetchProducts).toHaveBeenCalledWith({
      sort: "name",
      locale: "es",
      limit: 24,
      category: "peptides",
    });

    // REPLACED, not appended — this is a different query, not the next page.
    expect(await screen.findByText("Omega-3")).toBeInTheDocument();
    expect(screen.queryByText("Creatina")).not.toBeInTheDocument();
  });

  it("keeps the active search term when a category pill is clicked", async () => {
    // Without this, switching category while a search is active would
    // silently drop back to the whole category rather than staying scoped to
    // the search the shopper is actually looking at.
    fetchProducts.mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
    renderFiltered({ initialSearch: "bpc-157" });

    await userEvent.click(screen.getByRole("button", { name: "Péptidos" }));

    expect(fetchProducts).toHaveBeenCalledWith({
      sort: "name",
      locale: "es",
      limit: 24,
      category: "peptides",
      search: "bpc-157",
    });
  });

  it("drops the category from the query when 'all' is chosen again", async () => {
    fetchProducts.mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
    renderFiltered();

    await userEvent.click(screen.getByRole("button", { name: "Péptidos" }));
    // The pills are disabled while a query is in flight, so the second click
    // has to wait for the first to settle rather than being swallowed.
    await waitFor(() => expect(screen.getByRole("button", { name: "Todos" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Todos" }));

    // ...and "all" keeps packs out, as the server's page one does.
    expect(fetchProducts).toHaveBeenLastCalledWith({
      sort: "name",
      locale: "es",
      limit: 24,
      kind: "SIMPLE",
    });
  });

  it("pages within the selected category, never back into the whole catalog", async () => {
    // Two DISTINCT pages: re-serving page one as page two would collide on the
    // React key and mask the very warning that would report a re-sent row.
    fetchProducts
      .mockResolvedValueOnce({
        items: [product("omega-3", "Omega-3")],
        nextCursor: "cursor-3",
        hasMore: true,
      })
      .mockResolvedValueOnce({
        items: [product("magnesium", "Magnesio")],
        nextCursor: null,
        hasMore: false,
      });
    renderFiltered();

    await userEvent.click(screen.getByRole("button", { name: "Péptidos" }));
    await screen.findByText("Omega-3");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Ver más productos" })).toBeEnabled(),
    );
    await userEvent.click(screen.getByRole("button", { name: "Ver más productos" }));

    expect(fetchProducts).toHaveBeenLastCalledWith({
      sort: "name",
      locale: "es",
      cursor: "cursor-3",
      category: "peptides",
    });
  });

  it("keeps the pills on screen when a category has no products", async () => {
    // The empty state used to be an early return, which took the filter with it
    // — a shopper who picked an empty category had no control left to leave it.
    fetchProducts.mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
    renderFiltered();

    await userEvent.click(screen.getByRole("button", { name: "SARMs" }));

    expect(
      await screen.findByText("No hay productos disponibles ahora mismo."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Todos" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Péptidos" })).toBeInTheDocument();
  });

  it("reverts the pill when the category query fails", async () => {
    // A selected pill over the previous category's products would tell the
    // shopper they are looking at a filter they are not.
    fetchProducts.mockRejectedValue(new Error("upstream down"));
    renderFiltered();

    await userEvent.click(screen.getByRole("button", { name: "Péptidos" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No se pudieron cargar más productos.",
    );
    expect(screen.getByRole("button", { name: "Todos" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Péptidos" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByText("Creatina")).toBeInTheDocument();
  });

  it("labels the pills in the active locale, from the CANONICAL list", () => {
    // Not from the loaded products: pills derived from a filtered page collapse
    // to the one category still on screen, stranding the shopper inside it.
    renderFiltered({ initialProducts: [product("creatine", "Creatina")] });

    expect(screen.getByRole("button", { name: "Péptidos" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "SARMs" })).toBeInTheDocument();
  });

  it("renders no pills at all when the caller supplies no category list", () => {
    renderCatalog();
    expect(screen.queryByRole("button", { name: "Péptidos" })).not.toBeInTheDocument();
  });
});

/**
 * The filter and the URL.
 *
 * `/products?category=<slug>` is the link every home-page category chip uses.
 * The server resolves it and renders page one already filtered; this component's
 * only job is to show WHICH pill that was — and, once a shopper changes it, to
 * put the new one back in the address bar so the view they are looking at is the
 * view they can send someone.
 */
describe("ProductCatalog URL category", () => {
  const CATEGORIES = [
    category("peptides", "Péptidos", "Peptides"),
    category("sarms", "SARMs", "SARMs"),
  ];

  function renderFiltered(props: Partial<React.ComponentProps<typeof ProductCatalog>> = {}) {
    return renderCatalog({ categories: CATEGORIES, pageSize: 24, ...props });
  }

  beforeEach(() => {
    window.history.replaceState(null, "", "/products");
  });

  it("lights the pill the URL asked for, without re-fetching the page it was given", () => {
    renderFiltered({ initialCategory: "peptides" });

    expect(screen.getByRole("button", { name: "Péptidos" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Todos" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    // The server already applied the filter; asking again would be a second copy
    // of a page that is on screen.
    expect(fetchProducts).not.toHaveBeenCalled();
  });

  it("pages within the URL's category rather than back into the whole catalog", async () => {
    fetchProducts.mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
    renderFiltered({ initialCategory: "peptides" });

    await userEvent.click(screen.getByRole("button", { name: "Ver más productos" }));

    expect(fetchProducts).toHaveBeenCalledWith({
      sort: "name",
      locale: "es",
      cursor: "cursor-2",
      category: "peptides",
    });
  });

  it("writes the chosen category into the URL so the view is shareable", async () => {
    fetchProducts.mockResolvedValue({
      items: [product("omega-3", "Omega-3")],
      nextCursor: null,
      hasMore: false,
    });
    renderFiltered();

    await userEvent.click(screen.getByRole("button", { name: "Péptidos" }));
    await screen.findByText("Omega-3");

    expect(window.location.search).toBe("?category=peptides");
  });

  it("drops the parameter again when 'all' is chosen", async () => {
    fetchProducts.mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
    renderFiltered({ initialCategory: "peptides" });
    window.history.replaceState(null, "", "/products?category=peptides");

    await userEvent.click(screen.getByRole("button", { name: "Todos" }));
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  it("leaves the URL alone when the category query FAILS", async () => {
    // A URL naming a category whose products did not load is a link that promises
    // something the page is not showing — and it is the link a shopper copies.
    fetchProducts.mockRejectedValue(new Error("upstream down"));
    renderFiltered();

    await userEvent.click(screen.getByRole("button", { name: "Péptidos" }));
    await screen.findByRole("alert");

    expect(window.location.search).toBe("");
  });

  it("never writes a category parameter onto a fixed-scope page", async () => {
    // `/bundles` owns its category as part of its identity; `?category=bundles`
    // there would be noise, and the pills are not even rendered.
    fetchProducts.mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
    renderCatalog({ category: "bundles", showFilters: false });

    await userEvent.click(screen.getByRole("button", { name: "Ver más productos" }));

    expect(window.location.search).toBe("");
  });
});
