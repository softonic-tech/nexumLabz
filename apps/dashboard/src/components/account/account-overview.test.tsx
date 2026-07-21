import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { Address, Customer, OrderSummary } from "@nexum/contracts";
import { AccountOverview } from "./account-overview";
import { buildAddress, buildCustomer, buildOrderSummary } from "@/lib/account/fixtures";
import esMessages from "../../../messages/es.json";

function renderOverview(options: {
  customer?: Customer;
  recentOrders?: readonly OrderSummary[];
  defaultAddress?: Address | null;
} = {}) {
  render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <AccountOverview
        customer={options.customer ?? buildCustomer()}
        recentOrders={options.recentOrders ?? [buildOrderSummary()]}
        defaultAddress={
          options.defaultAddress === undefined ? buildAddress() : options.defaultAddress
        }
      />
    </NextIntlClientProvider>,
  );
}

describe("AccountOverview", () => {
  it("greets the customer by name", () => {
    renderOverview();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Hola, Elena Ruiz");
  });

  it("falls back to a plain greeting when no name is on file", () => {
    // "Hola, null" is the obvious failure; quietly greeting them by email
    // address is the subtle one.
    renderOverview({
      customer: buildCustomer({ firstName: null, lastName: null }),
    });

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("Hola");
    expect(heading).not.toHaveTextContent("null");
    expect(heading).not.toHaveTextContent("elena@example.com");
  });

  it("warns when the email address is still unverified", () => {
    renderOverview({ customer: buildCustomer({ emailVerifiedAt: null }) });

    expect(screen.getByText(/aún no está verificado/)).toBeInTheDocument();
  });

  it("does not warn when the email is verified", () => {
    renderOverview();

    expect(screen.queryByText(/aún no está verificado/)).not.toBeInTheDocument();
  });

  describe("recent orders", () => {
    it("lists them with status and total, linked to their detail pages", () => {
      renderOverview();

      const section = screen.getByRole("region", { name: "Pedidos recientes" });
      expect(
        within(section).getByRole("link", { name: /NX-2026-000123/ }),
      ).toHaveAttribute("href", "/orders/NX-2026-000123");
      expect(within(section).getByText("Entregado")).toBeInTheDocument();
      expect(within(section).getByText(/120,98/)).toBeInTheDocument();
    });

    it("offers a route to the full history", () => {
      renderOverview();

      expect(
        screen.getByRole("link", { name: "Ver todos los pedidos" }),
      ).toHaveAttribute("href", "/orders");
    });

    it("shows an empty state and hides the view-all link with no orders", () => {
      renderOverview({ recentOrders: [] });

      expect(screen.getByText("Todavía no tienes pedidos")).toBeInTheDocument();
      expect(
        screen.queryByRole("link", { name: "Ver todos los pedidos" }),
      ).not.toBeInTheDocument();
    });
  });

  describe("default address", () => {
    it("renders the saved default address", () => {
      renderOverview();

      const section = screen.getByRole("region", { name: "Dirección predeterminada" });
      expect(within(section).getByText("Calle Mayor 12")).toBeInTheDocument();
    });

    it("says so when there is none", () => {
      renderOverview({ defaultAddress: null });

      expect(screen.getByText("Sin dirección guardada")).toBeInTheDocument();
    });
  });

  it("links to profile, addresses and security", () => {
    renderOverview();

    const nav = screen.getByRole("navigation", { name: "Mi cuenta" });
    expect(within(nav).getByRole("link", { name: "Editar perfil" })).toHaveAttribute(
      "href",
      "/profile",
    );
    expect(within(nav).getByRole("link", { name: "Direcciones" })).toHaveAttribute(
      "href",
      "/addresses",
    );
    expect(within(nav).getByRole("link", { name: "Seguridad" })).toHaveAttribute(
      "href",
      "/security",
    );
  });
});
