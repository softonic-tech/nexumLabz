import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { ProductGrid } from "@/components/product-grid";
import esMessages from "../../messages/es.json";
import {
  buildCategory,
  buildProduct,
  buildVariant,
  fixtureId,
} from "@/test/catalog-fixtures";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...p }: { href: string | { pathname: string }; children: React.ReactNode }) => (
    <a href={typeof href === "string" ? href : href.pathname} {...p}>{children}</a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

// Every card now renders `QuickAddButton`, a client component that reads the
// cart — mocked so this suite stays about the GRID's own filtering logic.
vi.mock("@/components/cart-provider", () => ({
  useCart: () => ({ add: vi.fn(async () => {}) }),
  MAX_LINE_QUANTITY: 99,
}));

const products = [
  buildProduct({
    id: fixtureId(0),
    slug: "bpc",
    translations: [
      { locale: "es", name: "BPC" },
      { locale: "en", name: "BPC" },
    ],
    variants: [buildVariant({ productId: fixtureId(0), sku: "NX-BPC-1", priceGross: 1000 })],
    categories: [
      buildCategory({
        id: fixtureId(2),
        slug: "repair",
        name: { es: "Recuperación", en: "Recovery" },
      }),
    ],
  }),
  buildProduct({
    id: fixtureId(4),
    slug: "sema",
    translations: [
      { locale: "es", name: "SEMA" },
      { locale: "en", name: "SEMA" },
    ],
    variants: [buildVariant({ productId: fixtureId(4), sku: "NX-SEM-1", priceGross: 1000 })],
    categories: [
      buildCategory({
        id: fixtureId(3),
        slug: "glp",
        name: { es: "Quemadores", en: "Fat burners" },
      }),
    ],
  }),
];

function renderGrid(props: { showFilters?: boolean } = {}, locale: "es" | "en" = "es") {
  return render(
    <NextIntlClientProvider locale={locale} messages={esMessages}>
      <ProductGrid products={products} {...props} />
    </NextIntlClientProvider>,
  );
}

describe("ProductGrid", () => {
  it("renders every product", () => {
    renderGrid();
    expect(screen.getByText("BPC")).toBeInTheDocument();
    expect(screen.getByText("SEMA")).toBeInTheDocument();
  });

  it("filters by category", async () => {
    renderGrid();
    await userEvent.click(screen.getByRole("button", { name: "Quemadores" }));
    expect(screen.queryByText("BPC")).not.toBeInTheDocument();
    expect(screen.getByText("SEMA")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Todos" }));
    expect(screen.getByText("BPC")).toBeInTheDocument();
  });

  it("labels the filter pills in the ACTIVE locale, keyed by slug", () => {
    // Categories are a per-locale record on the product payload; the pill label
    // is resolved, and the filter itself keys on the slug so a translation gap
    // cannot merge two categories into one pill.
    renderGrid({}, "en");
    expect(screen.getByRole("button", { name: "Recovery" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fat burners" })).toBeInTheDocument();
  });

  it("hides filters when showFilters is false", () => {
    renderGrid({ showFilters: false });
    expect(screen.queryByRole("button", { name: "Todos" })).not.toBeInTheDocument();
  });
});
