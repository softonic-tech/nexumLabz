import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { CategoryListItem } from "@nexum/contracts";
import { Footer } from "@/components/footer";
import { buildCategory } from "@/test/catalog-fixtures";
import esMessages from "../../messages/es.json";

function renderFooter(categories: readonly CategoryListItem[] = []) {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <Footer categories={categories} />
    </NextIntlClientProvider>,
  );
}

describe("Footer", () => {
  it("always renders the research-use-only compliance disclaimer", () => {
    renderFooter();
    expect(screen.getByTestId("compliance-disclaimer")).toHaveTextContent(
      "fines de investigación",
    );
  });

  it("links to legal pages", () => {
    renderFooter();
    expect(screen.getByRole("link", { name: "Términos" })).toHaveAttribute("href", "/terms");
    expect(screen.getByRole("link", { name: "Privacidad" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "Descargo de responsabilidad" })).toHaveAttribute("href", "/disclaimer");
    expect(screen.getByRole("link", { name: "Aviso legal" })).toHaveAttribute("href", "/notice");
    expect(screen.getByRole("link", { name: "Envíos" })).toHaveAttribute("href", "/shipping-returns");
    expect(screen.getByRole("link", { name: "Devoluciones" })).toHaveAttribute("href", "/returns");
  });

  it("links to shop pages", () => {
    renderFooter();
    expect(screen.getByRole("link", { name: "Todos los productos" })).toHaveAttribute("href", "/products");
    expect(screen.getByRole("link", { name: "Packs" })).toHaveAttribute("href", "/bundles");
    expect(screen.getByRole("link", { name: "Certificados" })).toHaveAttribute("href", "/coa");
  });

  it("links to the blog", () => {
    renderFooter();
    expect(screen.getByRole("link", { name: "Blog" })).toHaveAttribute("href", "/blog");
  });

  it("links to the Instagram profile in a new tab", () => {
    renderFooter();
    const link = screen.getByRole("link", { name: "Instagram" });
    expect(link).toHaveAttribute("href", "https://www.instagram.com/nexumlabs.eu/");
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("links to the Telegram community", () => {
    renderFooter();
    const links = screen.getAllByRole("link", { name: "Comunidad de Telegram" });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link).toHaveAttribute("href", "https://t.me/nexumlabsgroup");
    }
  });

  it("lists real categories, excluding the internal bundles category", () => {
    const categories: CategoryListItem[] = [
      { ...buildCategory({ slug: "metabolico", name: { es: "Metabólico", en: "Metabolic" } }), productCount: 3 },
      { ...buildCategory({ slug: "bundles", name: { es: "Packs", en: "Bundles" } }), productCount: 1 },
    ];
    renderFooter(categories);

    expect(screen.getByRole("link", { name: "Metabólico" })).toHaveAttribute(
      "href",
      "/products?category=metabolico",
    );
    // "bundles" already has its own dedicated link in the shop column — it must
    // not also appear as a browsable category, or a shopper sees it twice.
    expect(screen.getAllByRole("link", { name: "Packs" })).toHaveLength(1);
  });

  it("does not render an empty categories column when none are supplied", () => {
    renderFooter([]);
    expect(screen.queryByText("Categorías")).not.toBeInTheDocument();
  });

  it("shows the secure-payment section", () => {
    renderFooter();
    expect(screen.getByText("Pago seguro")).toBeInTheDocument();
    expect(screen.getByText("Visa")).toBeInTheDocument();
  });
});
