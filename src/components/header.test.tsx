import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { Header } from "@/components/header";
import { CartProvider } from "@/components/cart-provider";
import esMessages from "../../messages/es.json";

// next-intl navigation needs a Next router at runtime; stub it for jsdom.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...p }: { href: string | { pathname: string }; children: React.ReactNode }) => (
    <a href={typeof href === "string" ? href : href.pathname} {...p}>{children}</a>
  ),
  usePathname: () => "/",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

vi.mock("@/lib/wp/cocart", () => ({
  getStoredCartKey: vi.fn(() => null),
  addItem: vi.fn(),
  getCart: vi.fn(),
  updateItem: vi.fn(),
  removeItem: vi.fn(),
}));

import * as cocart from "@/lib/wp/cocart";

function renderHeader() {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <CartProvider>
        <Header />
      </CartProvider>
    </NextIntlClientProvider>,
  );
}

describe("Header", () => {
  afterEach(() => {
    vi.mocked(cocart.getStoredCartKey).mockReturnValue(null);
    vi.mocked(cocart.getCart).mockReset();
  });

  it("renders the primary nav", () => {
    renderHeader();
    expect(screen.getByRole("link", { name: "Productos" })).toHaveAttribute("href", "/products");
    expect(screen.getByRole("link", { name: "Packs" })).toHaveAttribute("href", "/bundles");
    expect(screen.getByRole("link", { name: "FAQ" })).toHaveAttribute("href", "/faq");
    expect(screen.getByRole("link", { name: "Contacto" })).toHaveAttribute("href", "/contact");
  });

  it("links 'Iniciar sesión' out to the WordPress my-account page", () => {
    renderHeader();
    const account = screen.getByRole("link", { name: "Iniciar sesión" });
    expect(account).toHaveAttribute("href", expect.stringContaining("/my-account"));
  });

  it("shows a language switch to EN when locale is ES", () => {
    renderHeader();
    const switcher = screen.getByRole("button", { name: "Cambiar idioma" });
    expect(switcher).toBeInTheDocument();
    expect(switcher).toHaveTextContent("EN");
  });

  it("shows the cart item count when non-zero", async () => {
    vi.mocked(cocart.getStoredCartKey).mockReturnValue("k");
    vi.mocked(cocart.getCart).mockResolvedValue({
      items: [],
      item_count: 2,
      totals: { total: "0", currency_code: "USD", currency_minor_unit: 2 },
    });
    renderHeader();
    expect(await screen.findByRole("link", { name: "Carrito (2)" })).toBeInTheDocument();
  });
});
