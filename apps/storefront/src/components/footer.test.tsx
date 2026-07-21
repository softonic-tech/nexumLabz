import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { Footer } from "@/components/footer";
import esMessages from "../../messages/es.json";

function renderFooter() {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <Footer />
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
    expect(screen.getByRole("link", { name: "Envíos" })).toHaveAttribute("href", "/shipping-returns");
    expect(screen.getByRole("link", { name: "Devoluciones" })).toHaveAttribute("href", "/shipping-returns");
  });

  it("links to shop pages", () => {
    renderFooter();
    expect(screen.getByRole("link", { name: "Todos los productos" })).toHaveAttribute("href", "/products");
    expect(screen.getByRole("link", { name: "Packs" })).toHaveAttribute("href", "/bundles");
  });
});
