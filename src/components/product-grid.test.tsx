import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { ProductGrid } from "@/components/product-grid";
import esMessages from "../../messages/es.json";
import type { Product } from "@/lib/types";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...p }: { href: string | { pathname: string }; children: React.ReactNode }) => (
    <a href={typeof href === "string" ? href : href.pathname} {...p}>{children}</a>
  ),
}));

const make = (id: number, slug: string, catSlug: string, catName: string): Product => ({
  id,
  name: slug.toUpperCase(),
  slug,
  short_description: "",
  description: "",
  on_sale: false,
  prices: {
    price: "1000",
    regular_price: "1000",
    sale_price: "1000",
    currency_code: "EUR",
    currency_symbol: "€",
    currency_minor_unit: 2,
  },
  images: [],
  categories: [{ id, name: catName, slug: catSlug }],
});

const products = [
  make(1, "bpc", "repair", "Recuperación"),
  make(2, "sema", "glp", "Quemadores"),
];

function renderGrid(props: { showFilters?: boolean } = {}) {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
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

  it("hides filters when showFilters is false", () => {
    renderGrid({ showFilters: false });
    expect(screen.queryByRole("button", { name: "Todos" })).not.toBeInTheDocument();
  });
});
