import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { toMinor } from "@nexum/money";
import { Header } from "@/components/header";
import { CartProvider } from "@/components/cart-provider";
import esMessages from "../../messages/es.json";
import { SESSION_CHANGED_EVENT } from "@/lib/session/session-changed";
import { buildCategory } from "@/test/catalog-fixtures";

const { pushMock, replaceMock } = vi.hoisted(() => ({ pushMock: vi.fn(), replaceMock: vi.fn() }));

// next-intl navigation needs a Next router at runtime; stub it for jsdom.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...p }: { href: string | { pathname: string }; children: React.ReactNode }) => (
    <a href={typeof href === "string" ? href : href.pathname} {...p}>{children}</a>
  ),
  usePathname: () => "/",
  useRouter: () => ({ replace: replaceMock, push: pushMock }),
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
  applyDiscountCode: vi.fn(),
  removeDiscountCode: vi.fn(),
  // The drawer asks for the free-shipping threshold once it is opened.
  fetchFreeShippingThreshold: vi.fn(async () => null),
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

/**
 * The pages, language switch and account control live in the menu drawer
 * (roadmap NX-09), so tests about them open it first. A synchronous click, so
 * tests that are not otherwise async stay that way.
 */
function renderHeaderWithMenuOpen(viewer: { firstName: string | null; email: string } | null = null) {
  const result = renderHeader(viewer);
  fireEvent.click(screen.getByRole("button", { name: "Menú" }));
  return result;
}

/**
 * Answer `GET /api/auth/session` with a given viewer.
 *
 * The header resolves the identity itself now, because the catalogue is served
 * from a shared ISR cache and a layout-resolved viewer was baked into HTML that
 * every visitor received. Stubbing the endpoint is what makes the anonymous case
 * deterministic instead of "whatever an unstubbed fetch does in jsdom".
 */
function stubSession(viewer: { firstName: string | null; email: string } | null): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ viewer }), { status: 200 })),
  );
}

describe("Header", () => {
  beforeEach(() => {
    stubSession(null);
  });

  afterEach(() => {
    vi.mocked(api.readStoredCartToken).mockReset().mockReturnValue(null);
    vi.mocked(api.fetchCart).mockReset();
    vi.unstubAllGlobals();
    delete process.env.NEXT_PUBLIC_ACCOUNT_URL;
    pushMock.mockClear();
    replaceMock.mockClear();
  });

  it("renders every page in the menu drawer", () => {
    renderHeaderWithMenuOpen();
    const drawer = within(screen.getByRole("dialog"));
    expect(drawer.getByRole("link", { name: "Productos" })).toHaveAttribute("href", "/products");
    expect(drawer.getByRole("link", { name: "Packs" })).toHaveAttribute("href", "/bundles");
    expect(drawer.getByRole("link", { name: "FAQ" })).toHaveAttribute("href", "/faq");
    expect(drawer.getByRole("link", { name: "Contacto" })).toHaveAttribute("href", "/contact");
    expect(drawer.getByRole("link", { name: "Blog" })).toHaveAttribute("href", "/blog");
  });

  it("labels the certificates page 'Certificados', not 'Análisis COA' (client request, Nov 2026)", () => {
    renderHeaderWithMenuOpen();
    expect(within(screen.getByRole("dialog")).getByRole("link", { name: "Certificados" })).toHaveAttribute(
      "href",
      "/coa",
    );
    expect(screen.queryByRole("link", { name: /Análisis COA/ })).not.toBeInTheDocument();
  });

  it("puts exactly Products, Certificates and Contact in the bar (desktop, client request 2026-11-03)", () => {
    renderHeader();
    const bar = within(screen.getByRole("navigation", { name: "Navegación principal" }));
    expect(bar.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Productos", "/products"],
      ["Certificados", "/coa"],
      ["Contacto", "/contact"],
    ]);
  });

  it("switches language from the bar, and closes on Escape", async () => {
    const user = userEvent.setup();
    renderHeader();

    const toggle = screen.getByRole("button", { name: "Cambiar idioma: Español" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    const list = within(screen.getByRole("list", { name: "Cambiar idioma" }));
    expect(list.getAllByRole("button").map((option) => option.getAttribute("lang"))).toEqual(["es", "en", "fr", "nl"]);
    expect(list.getByRole("button", { name: "Español" })).toHaveAttribute("aria-current", "true");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("list", { name: "Cambiar idioma" })).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();

    await user.click(toggle);
    await user.click(screen.getByRole("button", { name: "Inglés" }));
    expect(replaceMock).toHaveBeenCalledWith("/", { locale: "en" });
    expect(screen.queryByRole("list", { name: "Cambiar idioma" })).not.toBeInTheDocument();
  });

  it("offers sign-in on THIS origin, with or without a dashboard configured", async () => {
    // The sign-in link used to point at the dashboard, so an unset
    // NEXT_PUBLIC_ACCOUNT_URL removed it entirely. It is now a storefront route
    // backed by this app's own BFF, so it no longer depends on that variable —
    // a store with no dashboard configured can still sign a customer in.
    delete process.env.NEXT_PUBLIC_ACCOUNT_URL;
    renderHeaderWithMenuOpen();
    // `find`, not `get`: the identity is resolved after hydration, so the
    // control is deliberately absent for one tick rather than guessing.
    expect(await screen.findByRole("link", { name: "Iniciar sesión" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
  });

  it("RESOLVES a signed-in customer from the session endpoint, not from the cached HTML", async () => {
    // THE REGRESSION TEST FOR THE REPORTED BUG. The layout used to resolve the
    // viewer, and every catalogue route is ISR — so the anonymous header was
    // rendered once at build time and served to signed-in customers forever.
    // Here the header is given NO viewer, exactly as the cached document does,
    // and must still end up greeting Ana.
    stubSession({ firstName: "Ana", email: "ana@example.test" });
    process.env.NEXT_PUBLIC_ACCOUNT_URL = "https://app.example.test";

    renderHeaderWithMenuOpen(null);

    expect(await screen.findByTestId("account-viewer")).toHaveTextContent("Hola, Ana");
    expect(screen.queryByRole("link", { name: "Iniciar sesión" })).not.toBeInTheDocument();
  });

  it("RE-RESOLVES when told the session changed — the sign-in path", async () => {
    // THE OTHER HALF OF THE REPORTED BUG. The header lives in the layout, which
    // SURVIVES the client-side navigation sign-in performs, so it never
    // remounts and its effect never re-runs. `router.refresh()` cannot help:
    // it re-renders server components, and this state is the client's. Without
    // the explicit signal the greeting only appears after a full page load.
    renderHeaderWithMenuOpen(null);
    expect(await screen.findByRole("link", { name: "Iniciar sesión" })).toBeInTheDocument();

    stubSession({ firstName: "Ana", email: "ana@example.test" });
    act(() => {
      window.dispatchEvent(new Event(SESSION_CHANGED_EVENT));
    });

    expect(await screen.findByTestId("account-viewer")).toHaveTextContent("Hola, Ana");
    expect(screen.queryByRole("link", { name: "Iniciar sesión" })).not.toBeInTheDocument();
  });

  it("RE-RESOLVES back to anonymous — the sign-out path", async () => {
    // A greeting that outlives the session it names is the same class of defect
    // pointing the other way.
    stubSession({ firstName: "Ana", email: "ana@example.test" });
    renderHeaderWithMenuOpen(null);
    expect(await screen.findByTestId("account-viewer")).toBeInTheDocument();

    stubSession(null);
    act(() => {
      window.dispatchEvent(new Event(SESSION_CHANGED_EVENT));
    });

    expect(await screen.findByRole("link", { name: "Iniciar sesión" })).toBeInTheDocument();
    expect(screen.queryByTestId("account-viewer")).not.toBeInTheDocument();
  });

  it("shows NEITHER state while the identity is still unknown", async () => {
    // A placeholder, not "Sign in". Rendering the anonymous control during the
    // fetch would show every signed-in customer the wrong answer — the same
    // defect as the bug, just briefer.
    let release: (value: Response) => void = () => undefined;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { release = resolve; })));

    renderHeaderWithMenuOpen(null);

    expect(screen.queryByRole("link", { name: "Iniciar sesión" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("account-viewer")).not.toBeInTheDocument();
    expect(screen.getByTestId("account-pending")).toBeInTheDocument();

    release(new Response(JSON.stringify({ viewer: null }), { status: 200 }));
    expect(await screen.findByRole("link", { name: "Iniciar sesión" })).toBeInTheDocument();
  });

  it("greets a signed-in customer by name and offers a way out", () => {
    renderHeaderWithMenuOpen({ firstName: "Ana", email: "ana@example.test" });
    expect(screen.getByTestId("account-viewer")).toHaveTextContent("Hola, Ana");
    expect(screen.getByRole("button", { name: "Cerrar sesión" })).toBeInTheDocument();
    // The sign-in control is the OTHER state; showing both is the bug this
    // assertion exists to catch.
    expect(screen.queryByRole("link", { name: "Iniciar sesión" })).not.toBeInTheDocument();
  });

  it("falls back to the email local part when the customer has no first name", () => {
    renderHeaderWithMenuOpen({ firstName: null, email: "ana@example.test" });
    expect(screen.getByTestId("account-viewer")).toHaveTextContent("Hola, ana");
    // Never the full address: an email on screen in a shop is a privacy leak to
    // anyone glancing at the device.
    expect(screen.getByTestId("account-viewer")).not.toHaveTextContent("@example.test");
  });

  it("shows NO dashboard link when no origin is configured", () => {
    // The original invariant, preserved: the account area lives on a separate
    // origin, so its link can only be configured, never derived.
    delete process.env.NEXT_PUBLIC_ACCOUNT_URL;
    renderHeaderWithMenuOpen({ firstName: "Ana", email: "ana@example.test" });
    expect(screen.getByTestId("account-viewer")).toHaveTextContent("Hola, Ana");
    expect(screen.queryByTestId("account-dashboard-link")).not.toBeInTheDocument();
  });

  it("offers a dashboard link at the configured origin when signed in", () => {
    process.env.NEXT_PUBLIC_ACCOUNT_URL = "https://account.test/";
    renderHeaderWithMenuOpen({ firstName: "Ana", email: "ana@example.test" });
    // The trailing slash on the configured origin must not survive into a
    // double-slashed path. `/es/` because English is the default language
    // since November 2026 (NX-05), so the Spanish dashboard is prefixed.
    expect(screen.getByTestId("account-dashboard-link")).toHaveAttribute(
      "href",
      "https://account.test/es/",
    );
  });

  it("orders the bar menu, logo, pages, then language, search and cart", () => {
    renderHeader();

    const menu = screen.getByRole("button", { name: "Menú" });
    const logo = screen.getByRole("link", { name: "NexumLabs" });
    const nav = screen.getByRole("navigation", { name: "Navegación principal" });
    const language = screen.getByRole("button", { name: /Cambiar idioma/ });
    const search = screen.getByRole("button", { name: "Buscar productos" });
    const cart = screen.getByRole("link", { name: "Carrito" });

    // DOM order is the visual order in the grid, on both layouts.
    const follows = (a: Element, b: Element): boolean =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(menu, logo)).toBe(true);
    expect(follows(logo, nav)).toBe(true);
    expect(follows(nav, language)).toBe(true);
    expect(follows(language, search)).toBe(true);
    expect(follows(search, cart)).toBe(true);
    expect(language.closest(".header__end")).not.toBeNull();
    expect(menu.closest(".header__start")).not.toBeNull();
    expect(search.closest(".header__end")).not.toBeNull();
    expect(cart.closest(".header__end")).not.toBeNull();
  });

  it("keeps the other pages out of the bar until the menu is opened", async () => {
    const user = userEvent.setup();
    renderHeader();

    expect(screen.queryByRole("link", { name: "Packs" })).not.toBeInTheDocument();
    const menu = screen.getByRole("button", { name: "Menú" });
    expect(menu).toHaveAttribute("aria-expanded", "false");

    await user.click(menu);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("link", { name: "Productos" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("offers every language in the menu and marks the current one", () => {
    renderHeaderWithMenuOpen();

    const group = screen.getByRole("group", { name: "Cambiar idioma" });
    const options = within(group).getAllByRole("button");
    expect(options.map((option) => option.getAttribute("lang"))).toEqual(["es", "en", "fr", "nl"]);
    expect(within(group).getByRole("button", { name: "Español" })).toHaveAttribute("aria-current", "true");
  });

  it("lists the categories in the menu, without the internal bundles category", () => {
    render(
      <NextIntlClientProvider locale="es" messages={esMessages}>
        <CartProvider>
          <Header
            viewer={null}
            categories={[
              { ...buildCategory({ slug: "metabolico", name: { es: "Metabólico", en: "Metabolic" } }), productCount: 3 },
              { ...buildCategory({ slug: "bundles", name: { es: "Packs", en: "Bundles" } }), productCount: 2 },
              { ...buildCategory({ slug: "vacia", name: { es: "Vacía", en: "Empty" } }), productCount: 0 },
            ]}
          />
        </CartProvider>
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Menú" }));

    expect(screen.getByRole("link", { name: "Metabólico" })).toHaveAttribute(
      "href",
      "/products?category=metabolico",
    );
    expect(screen.queryByRole("link", { name: "Vacía" })).not.toBeInTheDocument();
    // "Packs" appears once — the nav entry — not again as a category.
    expect(screen.getAllByRole("link", { name: "Packs" })).toHaveLength(1);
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
  discountCodes: [],
        problems: [],
        promotion: null,
        expiresAt: "2026-08-19T10:00:00.000Z",
        updatedAt: "2026-07-20T10:00:00.000Z",
      },
      issuedToken: null,
    });
    renderHeader();
    expect(await screen.findByRole("link", { name: "Carrito (2)" })).toBeInTheDocument();
  });

  it("OPENS THE DRAWER instead of navigating, without giving up the /cart URL", async () => {
    // Both halves matter. The control has to still be an anchor pointing at a
    // real page — that is what a visitor without JavaScript gets, and what a
    // cmd-click opens in a new tab — and a plain left click has to be
    // intercepted into the drawer rather than a navigation.
    const user = userEvent.setup();
    renderHeader();

    const control = screen.getByRole("link", { name: "Carrito" });
    expect(control).toHaveAttribute("href", "/cart");
    expect(control).toHaveAttribute("aria-haspopup", "dialog");
    expect(control).toHaveAttribute("aria-expanded", "false");

    await user.click(control);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Carrito" })).toBeInTheDocument();

    // ...and Escape hands the page back, control and all.
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("link", { name: "Carrito" })).toHaveAttribute("aria-expanded", "false");
  });

  it("reveals the search box only after the icon is clicked", async () => {
    const user = userEvent.setup();
    renderHeader();

    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: "Buscar productos" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    await user.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("searchbox")).toBeInTheDocument();
  });

  it("navigates to the results page with the typed query on submit", async () => {
    const user = userEvent.setup();
    renderHeader();

    await user.click(screen.getByRole("button", { name: "Buscar productos" }));
    await user.type(screen.getByRole("searchbox"), "bpc-157");
    await user.keyboard("{Enter}");

    expect(pushMock).toHaveBeenCalledWith("/products?q=bpc-157");
    // Closes itself, so a second open starts from a clean toggle state.
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });

  it("URL-encodes the query and trims surrounding whitespace", async () => {
    const user = userEvent.setup();
    renderHeader();

    await user.click(screen.getByRole("button", { name: "Buscar productos" }));
    await user.type(screen.getByRole("searchbox"), "  crema piel  ");
    await user.keyboard("{Enter}");

    expect(pushMock).toHaveBeenCalledWith("/products?q=crema%20piel");
  });

  it("does not navigate on an empty or whitespace-only search", async () => {
    const user = userEvent.setup();
    renderHeader();

    await user.click(screen.getByRole("button", { name: "Buscar productos" }));
    await user.type(screen.getByRole("searchbox"), "   ");
    await user.keyboard("{Enter}");

    expect(pushMock).not.toHaveBeenCalled();
    // Stays open: an empty submit is not a real search, so there is nothing to
    // close back to — the shopper is still mid-typing.
    expect(screen.getByRole("searchbox")).toBeInTheDocument();
  });
});
