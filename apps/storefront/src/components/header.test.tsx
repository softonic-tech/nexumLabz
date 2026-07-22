import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { toMinor } from "@nexum/money";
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

// The header renders inside a real CartProvider, so the provider's data source
// — the platform cart API client — is what has to be stubbed.
vi.mock("@/lib/api", () => ({
  readStoredCartToken: vi.fn((): string | null => null),
  clearStoredCartToken: vi.fn(),
  fetchCart: vi.fn(),
  addCartItem: vi.fn(),
  updateCartItemQuantity: vi.fn(),
  removeCartItem: vi.fn(),
}));

import * as api from "@/lib/api";

const TOKEN = "17I8KugQ3nQnQvJmXk9wYQ1cZ2bF4tR6sN8pL0aB1cD";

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
    vi.mocked(api.readStoredCartToken).mockReset().mockReturnValue(null);
    vi.mocked(api.fetchCart).mockReset();
    delete process.env.NEXT_PUBLIC_ACCOUNT_URL;
  });

  it("renders the primary nav", () => {
    renderHeader();
    expect(screen.getByRole("link", { name: "Productos" })).toHaveAttribute("href", "/products");
    expect(screen.getByRole("link", { name: "Packs" })).toHaveAttribute("href", "/bundles");
    expect(screen.getByRole("link", { name: "FAQ" })).toHaveAttribute("href", "/faq");
    expect(screen.getByRole("link", { name: "Contacto" })).toHaveAttribute("href", "/contact");
  });

  it("hides the account link when no dashboard origin is configured", () => {
    // The account area lives on a separate origin, so the link can only be
    // configured, never derived. Offering "Sign in" pointed at a guessed
    // hostname is worse than offering nothing — an unset NEXT_PUBLIC_ACCOUNT_URL
    // removes the control rather than falling back to a default.
    delete process.env.NEXT_PUBLIC_ACCOUNT_URL;
    renderHeader();
    expect(screen.queryByRole("link", { name: "Iniciar sesión" })).not.toBeInTheDocument();
  });

  it("links 'Iniciar sesión' at the configured dashboard origin", () => {
    process.env.NEXT_PUBLIC_ACCOUNT_URL = "https://account.test/";
    renderHeader();
    // The trailing slash on the configured origin must not survive into a
    // double-slashed path.
    expect(screen.getByRole("link", { name: "Iniciar sesión" })).toHaveAttribute(
      "href",
      "https://account.test/",
    );
  });

  it("shows a language switch to EN when locale is ES", () => {
    renderHeader();
    const switcher = screen.getByRole("button", { name: "Cambiar idioma" });
    expect(switcher).toBeInTheDocument();
    expect(switcher).toHaveTextContent("EN");
  });

  it("shows the cart item count when non-zero", async () => {
    vi.mocked(api.readStoredCartToken).mockReturnValue(TOKEN);
    vi.mocked(api.fetchCart).mockResolvedValue({
      cart: {
        id: "a0b1c2d3-e4f5-4a6b-8c9d-0e1f2a3b4c5d",
        customerId: null,
        items: [],
        itemCount: 2,
        totals: {
          currency: "EUR",
          subtotal: toMinor(0),
          discountTotal: toMinor(0),
          shippingTotal: toMinor(0),
          taxTotal: toMinor(0),
          grandTotal: toMinor(0),
        },
        discountCode: null,
        problems: [],
        expiresAt: "2026-08-19T10:00:00.000Z",
        updatedAt: "2026-07-20T10:00:00.000Z",
      },
      issuedToken: null,
    });
    renderHeader();
    expect(await screen.findByRole("link", { name: "Carrito (2)" })).toBeInTheDocument();
  });
});
