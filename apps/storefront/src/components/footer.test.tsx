import { render, screen, within } from "@testing-library/react";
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
  it("opens with the brand mark and the brand description, as in the client's reference", () => {
    renderFooter();
    const mark = screen.getByTestId("footer-mark");
    expect(mark).toHaveAttribute("alt", "Nexum Labs");
    expect(mark.getAttribute("src")).toContain("icon-192.png");
    expect(
      screen.getByText(/Nexum Labs suministra péptidos destinados únicamente a la investigación científica/),
    ).toBeInTheDocument();
  });

  it("always renders the research-use-only compliance disclaimer", () => {
    renderFooter();
    expect(screen.getByTestId("compliance-disclaimer")).toHaveTextContent(
      "fines de investigación",
    );
  });

  it("links to legal pages", () => {
    renderFooter();
    expect(screen.getByRole("link", { name: "Términos" })).toHaveAttribute("href", "/es/terms");
    expect(screen.getByRole("link", { name: "Privacidad" })).toHaveAttribute("href", "/es/privacy");
    // Twice on purpose: in the legal column and inside the compliance line itself.
    for (const link of screen.getAllByRole("link", { name: "Descargo de responsabilidad" })) {
      expect(link).toHaveAttribute("href", "/es/disclaimer");
    }
    expect(screen.getByRole("link", { name: "Aviso legal" })).toHaveAttribute("href", "/es/notice");
    expect(screen.getByRole("link", { name: "Envíos y entrega" })).toHaveAttribute("href", "/es/shipping-returns");
    expect(screen.getByRole("link", { name: "Devoluciones" })).toHaveAttribute("href", "/es/returns");
  });

  it("links to shop pages", () => {
    renderFooter();
    expect(screen.getByRole("link", { name: "Todos los productos" })).toHaveAttribute("href", "/es/products");
    expect(screen.getByRole("link", { name: "Packs" })).toHaveAttribute("href", "/es/bundles");
    expect(screen.getByRole("link", { name: "Certificados" })).toHaveAttribute("href", "/es/coa");
  });

  it("links to the blog", () => {
    renderFooter();
    expect(screen.getByRole("link", { name: "Blog" })).toHaveAttribute("href", "/es/blog");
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
      "/es/products?category=metabolico",
    );
    // "bundles" already has its own dedicated link in the shop column — it must
    // not also appear as a browsable category, or a shopper sees it twice.
    expect(screen.getAllByRole("link", { name: "Packs" })).toHaveLength(1);
  });

  it("does not render an empty categories column when none are supplied", () => {
    renderFooter([]);
    expect(screen.queryByText("Categorías")).not.toBeInTheDocument();
  });

  it("shows the secure-payment section, with every accepted method named", () => {
    renderFooter();
    expect(screen.getByText("Pago seguro")).toBeInTheDocument();
    // The cards are pictures; the method NAMES are what a screen reader hears.
    const methods = within(screen.getByRole("list", { name: "Métodos de pago aceptados" }));
    // Read past the aria-hidden card: iDEAL and Bancontact are drawn as
    // wordmarks, so their name also appears inside the decorative part.
    const spoken = (item: HTMLElement): string =>
      [...item.childNodes]
        .filter((node) => !(node instanceof HTMLElement && node.getAttribute("aria-hidden") === "true"))
        .map((node) => node.textContent ?? "")
        .join("");
    expect(methods.getAllByRole("listitem").map(spoken)).toEqual([
      "Visa",
      "Mastercard",
      "Apple Pay",
      "Bancontact",
      "iDEAL",
      "Klarna",
    ]);
  });

  it("puts the support email and Europe-wide shipping under the description (client request, 2026-11-03)", () => {
    renderFooter();
    expect(screen.getByRole("link", { name: "Correo de soporte: soporte@nexumlabs.eu" })).toHaveAttribute(
      "href",
      "mailto:soporte@nexumlabs.eu",
    );
    expect(screen.getByText("Envíos a toda Europa")).toBeInTheDocument();
  });

  it("shows the two trust tiles: secure payment and fast support", () => {
    renderFooter();
    expect(screen.getByText("Pago 100% seguro")).toBeInTheDocument();
    expect(screen.getByText("Cifrado SSL en todo momento")).toBeInTheDocument();
    expect(screen.getByText("Atención inmediata")).toBeInTheDocument();
    expect(screen.getByText("Respuesta en menos de 24 h")).toBeInTheDocument();
  });
});
