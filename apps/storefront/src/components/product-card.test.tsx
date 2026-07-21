import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProductCard } from "@/components/product-card";
import type { Product } from "@/lib/types";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...p }: { href: string | { pathname: string }; children: React.ReactNode }) => (
    <a href={typeof href === "string" ? href : href.pathname} {...p}>{children}</a>
  ),
}));

const product: Product = {
  id: 47,
  name: "Nexum Pre",
  slug: "nexum-pre",
  short_description: "",
  description: "",
  on_sale: false,
  prices: {
    price: "4999",
    regular_price: "4999",
    sale_price: "4999",
    currency_code: "EUR",
    currency_symbol: "€",
    currency_minor_unit: 2,
  },
  images: [{ id: 1, src: "https://wp.test/img.jpg", alt: "Nexum Pre" }],
  categories: [{ id: 3, name: "Pre-entreno", slug: "pre-entreno" }],
};

describe("ProductCard", () => {
  it("renders the price formatted for the active locale", () => {
    render(<ProductCard product={product} locale="es" />);
    // es-ES: decimal comma, symbol trailing ("49,99 €"). Match the number part
    // only — the symbol spacing (nbsp) varies by ICU version.
    expect(screen.getByText(/49,99/)).toBeInTheDocument();
  });

  it("links to the product detail page", () => {
    render(<ProductCard product={product} locale="es" />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/products/nexum-pre");
  });

  it("shows the category and a zero-padded REF number", () => {
    render(<ProductCard product={product} locale="es" />);
    expect(screen.getByText("Pre-entreno")).toBeInTheDocument();
    expect(screen.getByText("REF 0047")).toBeInTheDocument();
  });

  it("renders the product name", () => {
    render(<ProductCard product={product} locale="es" />);
    expect(screen.getByText("Nexum Pre")).toBeInTheDocument();
  });
});
