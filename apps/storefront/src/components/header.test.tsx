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

function renderHeader(viewer: { firstName: string | null; email: string } | null = null) {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <CartProvider>
        <Header viewer={viewer} />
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

  it("offers sign-in on THIS origin, with or without a dashboard configured", () => {
    // The sign-in link used to point at the dashboard, so an unset
    // NEXT_PUBLIC_ACCOUNT_URL removed it entirely. It is now a storefront route
    // backed by this app's own BFF, so it no longer depends on that variable —
    // a store with no dashboard configured can still sign a customer in.
    delete process.env.NEXT_PUBLIC_ACCOUNT_URL;
    renderHeader();
    expect(screen.getByRole("link", { name: "Iniciar sesión" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
  });

  it("greets a signed-in customer by name and offers a way out", () => {
    renderHeader({ firstName: "Ana", email: "ana@example.test" });
    expect(screen.getByTestId("account-viewer")).toHaveTextContent("Hola, Ana");
    expect(screen.getByRole("button", { name: "Cerrar sesión" })).toBeInTheDocument();
    // The sign-in control is the OTHER state; showing both is the bug this
    // assertion exists to catch.
    expect(screen.queryByRole("link", { name: "Iniciar sesión" })).not.toBeInTheDocument();
  });

  it("falls back to the email local part when the customer has no first name", () => {
    renderHeader({ firstName: null, email: "ana@example.test" });
    expect(screen.getByTestId("account-viewer")).toHaveTextContent("Hola, ana");
    // Never the full address: an email on screen in a shop is a privacy leak to
    // anyone glancing at the device.
    expect(screen.getByTestId("account-viewer")).not.toHaveTextContent("@example.test");
  });

  it("shows NO dashboard link when no origin is configured", () => {
    // The original invariant, preserved: the account area lives on a separate
    // origin, so its link can only be configured, never derived.
    delete process.env.NEXT_PUBLIC_ACCOUNT_URL;
    renderHeader({ firstName: "Ana", email: "ana@example.test" });
    expect(screen.getByTestId("account-viewer")).toHaveTextContent("Hola, Ana");
    expect(screen.queryByTestId("account-dashboard-link")).not.toBeInTheDocument();
  });

  it("offers a dashboard link at the configured origin when signed in", () => {
    process.env.NEXT_PUBLIC_ACCOUNT_URL = "https://account.test/";
    renderHeader({ firstName: "Ana", email: "ana@example.test" });
    // The trailing slash on the configured origin must not survive into a
    // double-slashed path.
    expect(screen.getByTestId("account-dashboard-link")).toHaveAttribute(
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
