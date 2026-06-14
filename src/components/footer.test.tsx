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
  it("always renders the EU food-supplement compliance disclaimer", () => {
    renderFooter();
    expect(screen.getByTestId("compliance-disclaimer")).toHaveTextContent(
      "complementos alimenticios",
    );
  });

  it("links to legal pages", () => {
    renderFooter();
    expect(screen.getByRole("link", { name: "Términos del servicio" })).toHaveAttribute("href", "/terms");
    expect(screen.getByRole("link", { name: "Política de privacidad" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "Envíos y devoluciones" })).toHaveAttribute("href", "/shipping-returns");
  });

  it("links to shop pages", () => {
    renderFooter();
    expect(screen.getByRole("link", { name: "Productos" })).toHaveAttribute("href", "/products");
    expect(screen.getByRole("link", { name: "Packs" })).toHaveAttribute("href", "/bundles");
  });
});
