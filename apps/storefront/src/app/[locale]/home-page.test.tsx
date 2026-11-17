import { render, screen, within } from "@testing-library/react";
import esMessages from "../../../messages/es.json";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  categoryListItemSchema,
  publicCertificateSchema,
  type CategoryListItem,
  type PublicProduct,
} from "@nexum/contracts";
import { buildProduct } from "@/test/catalog-fixtures";

/**
 * The home page — the client's own layout (November 2026): banner, trust
 * strip, featured products, categories, certificates, Telegram.
 *
 * What is pinned here is the WIRING: which data each section asks for, what
 * it filters out, and that one failed read empties one section rather than
 * the page. How each reused component renders is its own test's job.
 */

const { fetchProducts, fetchCategories, fetchCertificates, fetchCurrentPromotion } = vi.hoisted(() => ({
  fetchProducts: vi.fn(),
  fetchCategories: vi.fn(),
  fetchCertificates: vi.fn(),
  fetchCurrentPromotion: vi.fn(),
}));

vi.mock("@/lib/api", () => ({ fetchProducts, fetchCategories, fetchCertificates, fetchCurrentPromotion }));

// The banner is a client component with its own countdown; here only its
// placement is pinned.
vi.mock("@/components/promo", () => ({
  PromoBanner: () => <div data-testid="home-promo" />,
}));

/** Arrays the page reads through `t.raw`, keyed like the real catalog. */
const RAW: Readonly<Record<string, unknown>> = {
  trust: [
    { title: "Purity greater than 99%", body: "Tested by a third party" },
    { title: "Fast shipping", body: "Same-day dispatch" },
    { title: "A certificate for every batch", body: "Published, and checkable on the lab’s own site." },
    { title: "Discreet Shipping & Order Tracking", body: "We ship throughout Europe." },
  ],
  certificatesExplainer: [
    { title: "Identity", body: "i" },
    { title: "Purity", body: "p" },
    { title: "Concentration", body: "c" },
  ],
  telegramPoints: ["one", "two", "three", "four"],
  // The REAL questions, so the test pins the client's copy, not a stand-in.
  faqItems: esMessages.home.faqItems,
};

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(async () =>
    Object.assign((key: string) => key, { raw: (key: string): unknown => RAW[key] ?? [] }),
  ),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/product-grid", () => ({
  ProductGrid: ({ products }: { products: ReadonlyArray<{ slug: string }> }) => (
    <ul data-testid="featured-grid">
      {products.map((product) => (
        <li key={product.slug}>{product.slug}</li>
      ))}
    </ul>
  ),
}));

vi.mock("@/components/certificate-card", () => ({
  CertificateCard: ({ certificate }: { certificate: { id: string } }) => (
    <div data-testid="certificate-card" data-id={certificate.id} />
  ),
}));

import HomePage from "./page";

let nextId = 0;
function uuid(): string {
  nextId += 1;
  return `00000000-0000-4000-8000-${String(nextId).padStart(12, "0")}`;
}

function makeCategory(slug: string, es: string, productCount: number): CategoryListItem {
  return categoryListItemSchema.parse({
    id: uuid(),
    slug,
    name: { es, en: es },
    sortOrder: 0,
    productCount,
  });
}

function makeProduct(slug: string, kind: "SIMPLE" | "PACK" = "SIMPLE"): PublicProduct {
  return buildProduct({ id: uuid(), slug, kind });
}

function certificate(n: number) {
  return publicCertificateSchema.parse({
    id: uuid(),
    sample: `Sample ${String(n)}`,
    lotCode: null,
    purityPercent: null,
    laboratory: null,
    verificationKey: null,
    verificationUrl: null,
    fileType: "application/pdf",
    product: null,
  });
}

function catalog(items: PublicProduct[]) {
  return { items, nextCursor: null, hasMore: false };
}

function params(locale: string) {
  return { params: Promise.resolve({ locale }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchProducts.mockResolvedValue(catalog([]));
  fetchCategories.mockResolvedValue([]);
  fetchCertificates.mockResolvedValue([]);
  fetchCurrentPromotion.mockResolvedValue(null);
});

describe("HomePage — the 2x1 banner", () => {
  it("opens the page while a promotion runs, and is absent otherwise", async () => {
    fetchCurrentPromotion.mockResolvedValueOnce({
      kind: "BUY_ONE_GET_ONE",
      startsAt: "2026-11-17T00:00:00.000Z",
      endsAt: "2026-12-17T22:59:59.000Z",
    });
    const { container, unmount } = render(await HomePage(params("es")));
    expect(container.querySelector("[data-testid^='home-']")?.getAttribute("data-testid")).toBe("home-promo");
    unmount();

    const { queryByTestId } = render(await HomePage(params("es")));
    expect(queryByTestId("home-promo")).toBeNull();
  });
});

describe("HomePage — the client's section order", () => {
  it("renders banner, trust strip, featured, categories, certificates, Telegram and the FAQ, in that order", async () => {
    fetchProducts.mockResolvedValue(catalog([makeProduct("bpc-157")]));
    fetchCategories.mockResolvedValue([makeCategory("metabolico", "Metabólico", 2)]);

    const { container } = render(await HomePage(params("es")));

    const order = Array.from(container.querySelectorAll("[data-testid^='home-']")).map(
      (node) => node.getAttribute("data-testid"),
    );
    expect(order).toEqual([
      "home-banner",
      "home-trust",
      "home-featured",
      "home-categories",
      "home-coa",
      "home-telegram",
      "home-faq",
    ]);
  });
});

describe("HomePage — FAQ (client request, 2026-11-03)", () => {
  it("lists the client's four questions, and shows no rating", async () => {
    render(await HomePage(params("es")));

    const faq = screen.getByTestId("home-faq");
    // The stub `t` returns the key; the title copy itself is the catalogue's.
    expect(within(faq).getByRole("heading", { name: "faqTitle" })).toBeInTheDocument();
    expect(Array.from(faq.querySelectorAll("summary")).map((node) => node.textContent?.replace("+", "").trim())).toEqual([
      "¿Cuánto tarda la entrega?",
      "¿Hacéis envíos a toda Europa?",
      "¿Vuestros péptidos son de alta calidad?",
      "¿Vuestros productos son para uso humano?",
    ]);
    expect(faq.textContent).not.toMatch(/★|estrellas|valoraci/i);
  });
});

describe("HomePage — banner", () => {
  it("writes the headline as real text, so it is translated with the page", async () => {
    render(await HomePage(params("es")));

    const banner = screen.getByTestId("home-banner");
    expect(within(banner).getByRole("heading", { level: 1 })).toHaveTextContent("bannerTitle");
    expect(banner).toHaveTextContent("bannerLede");
    expect(banner).toHaveTextContent("bannerStrong");
  });

  it("offers the catalog and the certificates, as the sketch asks", async () => {
    render(await HomePage(params("es")));

    const banner = screen.getByTestId("home-banner");
    expect(within(banner).getByRole("link", { name: "ctaCatalog" })).toHaveAttribute("href", "/products");
    expect(within(banner).getByRole("link", { name: "ctaCertificates" })).toHaveAttribute("href", "/coa");
  });

  it("art-directs the picture: the full scene on wide screens, the vials alone on phones", async () => {
    const { container } = render(await HomePage(params("es")));

    const sources = Array.from(container.querySelectorAll("picture source"));
    expect(sources.map((source) => source.getAttribute("media"))).toEqual([
      "(min-width: 900px)",
      "(max-width: 899px)",
    ]);
    expect(sources[0]?.getAttribute("srcset")).toContain("hero-desktop.jpg");
    expect(sources[1]?.getAttribute("srcset")).toContain("hero-mobile.jpg");
    expect(container.querySelector("picture img")).toHaveAttribute("alt", "bannerImageAlt");
  });
});

describe("HomePage — trust strip", () => {
  it("shows the four promises the client listed", async () => {
    render(await HomePage(params("es")));

    const strip = screen.getByTestId("home-trust");
    const items = within(strip).getAllByRole("listitem");
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent("Purity greater than 99%");
    expect(items[0]).toHaveTextContent("Tested by a third party");
    expect(items[3]).toHaveTextContent("We ship throughout Europe.");
  });
});

describe("HomePage — featured products", () => {
  it("asks for eight SINGLE products in the order set in the admin", async () => {
    render(await HomePage(params("es")));

    expect(fetchProducts).toHaveBeenCalledWith({ sort: "manual", kind: "SIMPLE", limit: 8, locale: "es" });
  });

  it("shows them in the API's order and never a bundle, even if one slips through", async () => {
    fetchProducts.mockResolvedValue(
      catalog([makeProduct("first"), makeProduct("a-pack", "PACK"), makeProduct("second")]),
    );

    render(await HomePage(params("es")));

    const grid = screen.getByTestId("featured-grid");
    expect(within(grid).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "first",
      "second",
    ]);
    expect(within(screen.getByTestId("home-featured")).getByRole("link", { name: /featuredViewAll/ })).toHaveAttribute(
      "href",
      "/products",
    );
  });

  it("drops the section when the catalog read fails, and keeps the rest of the page", async () => {
    fetchProducts.mockRejectedValue(new Error("ECONNREFUSED"));
    fetchCategories.mockResolvedValue([makeCategory("metabolico", "Metabólico", 2)]);

    render(await HomePage(params("es")));

    expect(screen.queryByTestId("home-featured")).not.toBeInTheDocument();
    expect(screen.getByTestId("home-categories")).toBeInTheDocument();
    expect(screen.getByTestId("home-banner")).toBeInTheDocument();
  });
});

describe("HomePage — categories", () => {
  it("links each category to the filtered catalog, skipping the bundles category and empty ones", async () => {
    fetchCategories.mockResolvedValue([
      makeCategory("metabolico", "Metabólico", 3),
      makeCategory("bundles", "Packs", 4),
      makeCategory("vacia", "Vacía", 0),
      makeCategory("piel", "Piel", 1),
    ]);

    render(await HomePage(params("es")));

    const section = screen.getByTestId("home-categories");
    const links = within(section).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/products?category=metabolico",
      "/products?category=piel",
    ]);
    expect(links[0]).toHaveTextContent("Metabólico");
  });
});

describe("HomePage — certificates", () => {
  it("explains what a certificate shows and rails up to eight of them", async () => {
    fetchCertificates.mockResolvedValue(Array.from({ length: 10 }, (_, i) => certificate(i + 1)));

    render(await HomePage(params("es")));

    const section = screen.getByTestId("home-coa");
    expect(within(section).getAllByRole("listitem")).toHaveLength(3);
    expect(within(section).getAllByTestId("certificate-card")).toHaveLength(8);
    expect(within(section).getByRole("link", { name: /viewAll/ })).toHaveAttribute("href", "/coa");
  });
});

describe("HomePage — Telegram community", () => {
  it("invites visitors to the store's Telegram channel", async () => {
    render(await HomePage(params("es")));

    const block = screen.getByTestId("home-telegram");
    expect(within(block).getByRole("heading", { name: "telegramTitle" })).toBeInTheDocument();
    expect(within(block).getAllByRole("listitem")).toHaveLength(4);
    expect(within(block).getByRole("link", { name: "telegramCta" })).toHaveAttribute(
      "href",
      "https://t.me/nexumlabsgroup",
    );
  });
});
