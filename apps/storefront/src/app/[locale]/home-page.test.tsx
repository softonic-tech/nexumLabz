import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  categoryListItemSchema,
  publicBlogPostSummarySchema,
  publicCertificateSchema,
  publicProductSchema,
  type CategoryListItem,
  type PublicProduct,
} from "@nexum/contracts";

/**
 * The home page.
 *
 * The interesting behaviour is all in the derivation: category chips come from
 * `GET /v1/categories` rather than being scraped out of the product payload,
 * category and product names are per-locale records, and bundle prices are
 * integer minor units.
 *
 * The load-bearing case is that the two reads fail INDEPENDENTLY. Wrapping both
 * in one `Promise.all` under a single try/catch means a categories outage blanks
 * the product rail too — the whole page goes dark for a partial failure.
 */

const { fetchProducts, fetchCategories, fetchBlogPosts, fetchCertificates } = vi.hoisted(() => ({
  fetchProducts: vi.fn(),
  fetchCategories: vi.fn(),
  fetchBlogPosts: vi.fn(),
  fetchCertificates: vi.fn(),
}));

vi.mock("@/lib/api", () => ({ fetchProducts, fetchCategories, fetchBlogPosts, fetchCertificates }));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(async () =>
    Object.assign((key: string) => key, { raw: () => [] as unknown }),
  ),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/home/best-sellers-carousel", () => ({
  BestSellersCarousel: ({
    products,
    previousLabel,
    nextLabel,
  }: {
    products: ReadonlyArray<{ slug: string }>;
    previousLabel: string;
    nextLabel: string;
  }) => (
    // The scroll buttons have no visible text, so their `aria-label` IS their
    // name and it has to be translated. The double surfaces the two labels so
    // the WIRING is assertable here; whether the component actually applies them
    // is `best-sellers-carousel.test.tsx`'s job.
    <div
      data-testid="best-sellers"
      data-count={products.length}
      data-prev-label={previousLabel}
      data-next-label={nextLabel}
    />
  ),
}));

vi.mock("@/components/certificate-card", () => ({
  CertificateCard: ({ certificate }: { certificate: { id: string } }) => (
    <div data-testid="certificate-card" data-id={certificate.id} />
  ),
}));

vi.mock("@/components/home/vial-rail", () => ({
  VialRail: ({ products }: { products: ReadonlyArray<{ slug: string }> }) => (
    <div data-testid="vial-rail" data-count={products.length} />
  ),
}));

import HomePage from "./page";

const ISO = "2026-01-01T00:00:00.000Z";

let nextId = 0;
function uuid(): string {
  nextId += 1;
  return `00000000-0000-4000-8000-${String(nextId).padStart(12, "0")}`;
}

interface CategorySpec {
  readonly slug: string;
  readonly es: string;
  readonly en: string;
}

function makeCategory(spec: CategorySpec, productCount: number): CategoryListItem {
  return categoryListItemSchema.parse({
    id: uuid(),
    slug: spec.slug,
    name: { es: spec.es, en: spec.en },
    sortOrder: 0,
    productCount,
  });
}

function makeProduct(options: {
  slug: string;
  es: string;
  en: string;
  gross?: number;
  categories?: readonly CategorySpec[];
  kind?: "SIMPLE" | "PACK";
  hasPhoto?: boolean;
}): PublicProduct {
  const productId = uuid();
  const variantId = uuid();
  const gross = options.gross ?? 3450;
  const net = Math.round(gross / 1.21);

  return publicProductSchema.parse({
    id: productId,
    slug: options.slug,
    status: "ACTIVE",
    taxClass: "STANDARD",
    kind: options.kind ?? "SIMPLE",
    translations: [
      { locale: "es", name: options.es, shortDescription: "", description: "" },
      { locale: "en", name: options.en, shortDescription: "", description: "" },
    ],
    variants: [
      {
        id: variantId,
        productId,
        sku: `SKU-${variantId.slice(-4)}`,
        name: null,
        options: {},
        price: {
          currency: "EUR",
          net,
          tax: gross - net,
          gross,
          compareAtGross: null,
          taxRateBps: 2100,
        },
        weightGrams: 300,
        inventory: { variantId, available: 5, allowBackorder: false },
        batch: null,
        image: null,
        isActive: true,
        version: 0,
      },
    ],
    media:
      options.hasPhoto === true
        ? [
            {
              id: uuid(),
              url: "https://media.test/nexum-media/products/bundle.jpg",
              alt: { es: "Foto del pack", en: "Bundle photo" },
              width: 1200,
              height: 1200,
              sortOrder: 0,
            },
          ]
        : [],
    categories: (options.categories ?? []).map((category) => ({
      id: uuid(),
      slug: category.slug,
      name: { es: category.es, en: category.en },
      sortOrder: 0,
    })),
    restrictedCountries: [],
    createdAt: ISO,
    updatedAt: ISO,
    deletedAt: null,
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
  fetchBlogPosts.mockResolvedValue({ items: [], nextCursor: null, hasMore: false });
  fetchCertificates.mockResolvedValue([]);
});

function certificate(n: number) {
  return publicCertificateSchema.parse({
    id: `${String(n)}1111111-1111-4111-8111-111111111111`,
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

describe("HomePage", () => {
  describe("quality control / certificates of analysis", () => {
    it("previews the first three published certificates and links to the full page", async () => {
      fetchCertificates.mockResolvedValue([1, 2, 3, 4].map(certificate));

      render(await HomePage(params("es")));

      const section = screen.getByTestId("home-coa");
      const cards = within(section).getAllByTestId("certificate-card");
      expect(cards.map((card) => card.dataset["id"])).toEqual(
        [1, 2, 3].map((n) => `${String(n)}1111111-1111-4111-8111-111111111111`),
      );
      expect(within(section).getByRole("link", { name: /viewAll/ })).toHaveAttribute("href", "/coa");
    });

    it("keeps the rest of the section when the certificates read fails", async () => {
      fetchCertificates.mockRejectedValue(new Error("down"));

      render(await HomePage(params("es")));

      const section = screen.getByTestId("home-coa");
      expect(within(section).queryAllByTestId("certificate-card")).toHaveLength(0);
      expect(within(section).getByRole("link", { name: /viewAll/ })).toHaveAttribute("href", "/coa");
    });

  });

  it("reads the catalog by REAL best-seller rank, in the active locale", async () => {
    // `best_selling` is an aggregate over PAID order lines on the API, not a
    // curation flag. A section headed "Best sellers" that is actually "newest"
    // is a ranking claim the store cannot substantiate — and EU consumer law
    // treats ranking claims as representations.
    render(await HomePage(params("en")));

    expect(fetchProducts).toHaveBeenCalledWith({
      sort: "best_selling",
      limit: 100,
      locale: "en",
    });
    expect(fetchCategories).toHaveBeenCalledWith({ locale: "en" });
  });

  it("falls back to the default locale for an unroutable segment", async () => {
    render(await HomePage(params("de")));

    expect(fetchProducts).toHaveBeenCalledWith({
      sort: "best_selling",
      limit: 100,
      locale: "es",
    });
  });

  it("labels category chips in the active locale", async () => {
    fetchCategories.mockResolvedValue([
      makeCategory({ slug: "recuperacion", es: "Recuperación", en: "Recovery" }, 3),
    ]);

    render(await HomePage(params("en")));

    const chip = screen.getByRole("link", { name: "Recovery" });
    expect(chip).toHaveAttribute("href", "/products?category=recuperacion");
  });

  it("hides categories with nothing to show", async () => {
    fetchCategories.mockResolvedValue([
      makeCategory({ slug: "stocked", es: "Con stock", en: "Stocked" }, 2),
      makeCategory({ slug: "empty", es: "Vacía", en: "Empty" }, 0),
    ]);

    render(await HomePage(params("en")));

    expect(screen.getByRole("link", { name: "Stocked" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Empty" })).not.toBeInTheDocument();
  });

  it("renders bundles with a locale-formatted price from integer minor units", async () => {
    fetchProducts.mockResolvedValue(
      catalog([
        makeProduct({
          slug: "recovery-stack",
          es: "Stack Recuperación",
          en: "Recovery Stack",
          gross: 8990,
          kind: "PACK",
          categories: [
            { slug: "bundles", es: "Packs", en: "Bundles" },
            { slug: "recuperacion", es: "Recuperación", en: "Recovery" },
          ],
        }),
      ]),
    );

    render(await HomePage(params("es")));

    expect(screen.getByRole("heading", { name: "Stack Recuperación" })).toBeInTheDocument();
    expect(screen.getByText(/89,90/)).toBeInTheDocument();
    // Chips are built from the NON-bundles categories, upper-cased.
    expect(screen.getByText("RECUPERA")).toBeInTheDocument();
  });

  it("shows the pack's own uploaded photo instead of the placeholder vials", async () => {
    // This section used to never read `bundle.media` at all, so it showed the
    // decorative placeholder even for a pack with a real photo — the client's
    // exact report ("bundles still show a placeholder").
    fetchProducts.mockResolvedValue(
      catalog([
        makeProduct({
          slug: "recovery-stack",
          es: "Stack Recuperación",
          en: "Recovery Stack",
          kind: "PACK",
          hasPhoto: true,
        }),
      ]),
    );

    render(await HomePage(params("es")));

    expect(screen.getByAltText("Foto del pack")).toBeInTheDocument();
  });

  it("falls back to the decorative vials when the pack has no photo uploaded", async () => {
    fetchProducts.mockResolvedValue(
      catalog([
        makeProduct({
          slug: "recovery-stack",
          es: "Stack Recuperación",
          en: "Recovery Stack",
          kind: "PACK",
        }),
      ]),
    );

    const { container } = render(await HomePage(params("es")));

    expect(screen.queryByAltText("Foto del pack")).not.toBeInTheDocument();
    expect(container.querySelectorAll(".stack__vial")).toHaveLength(3);
  });

  it("omits the bundles section when nothing is kind PACK", async () => {
    fetchProducts.mockResolvedValue(
      catalog([makeProduct({ slug: "creatine", es: "Creatina", en: "Creatine" })]),
    );

    render(await HomePage(params("es")));

    expect(screen.queryByText(/89,90/)).not.toBeInTheDocument();
  });

  it("shows a pack even when nobody remembered to tag it into the bundles category", async () => {
    // The whole point of filtering on kind rather than a merchandising tag: a
    // pack product appears here by construction, not by an operator's
    // separate "also tag this bundles" step.
    fetchProducts.mockResolvedValue(
      catalog([
        makeProduct({
          slug: "recovery-stack",
          es: "Stack Recuperación",
          en: "Recovery Stack",
          gross: 8990,
          kind: "PACK",
        }),
      ]),
    );

    render(await HomePage(params("es")));

    expect(screen.getByText(/89,90/)).toBeInTheDocument();
  });

  it("does NOT show a SIMPLE product just because it carries the bundles category tag", async () => {
    fetchProducts.mockResolvedValue(
      catalog([
        makeProduct({
          slug: "creatine",
          es: "Creatina",
          en: "Creatine",
          gross: 8990,
          categories: [{ slug: "bundles", es: "Packs", en: "Bundles" }],
        }),
      ]),
    );

    render(await HomePage(params("es")));

    expect(screen.queryByText(/89,90/)).not.toBeInTheDocument();
  });

  it("caps the best-seller rail at eight and the vial rail at sixteen", async () => {
    fetchProducts.mockResolvedValue(
      catalog(
        Array.from({ length: 20 }, (_, index) =>
          makeProduct({ slug: `p-${index}`, es: `P${index}`, en: `P${index}` }),
        ),
      ),
    );

    render(await HomePage(params("es")));

    expect(screen.getByTestId("best-sellers")).toHaveAttribute("data-count", "8");
    expect(screen.getByTestId("vial-rail")).toHaveAttribute("data-count", "16");
  });

  it("hands the carousel TRANSLATED names for its two scroll buttons", async () => {
    // The buttons are bare chevrons; their `aria-label` is the only name a
    // screen reader gets, and it was hardcoded English on both locales. The
    // translator double here returns the key, so this asserts the page looks the
    // labels up at all rather than passing a literal.
    fetchProducts.mockResolvedValue(
      catalog([makeProduct({ slug: "creatine", es: "Creatina", en: "Creatine" })]),
    );

    render(await HomePage(params("es")));

    const rail = screen.getByTestId("best-sellers");
    expect(rail).toHaveAttribute("data-prev-label", "carouselPrevious");
    expect(rail).toHaveAttribute("data-next-label", "carouselNext");
  });

  it("still renders the category nav when the product read fails", async () => {
    fetchProducts.mockRejectedValue(new Error("catalog down"));
    fetchCategories.mockResolvedValue([
      makeCategory({ slug: "recuperacion", es: "Recuperación", en: "Recovery" }, 3),
    ]);

    render(await HomePage(params("es")));

    expect(screen.getByRole("link", { name: "Recuperación" })).toBeInTheDocument();
    expect(screen.getByTestId("vial-rail")).toHaveAttribute("data-count", "0");
  });

  it("still renders the product rails when the category read fails", async () => {
    fetchProducts.mockResolvedValue(
      catalog([makeProduct({ slug: "creatine", es: "Creatina", en: "Creatine" })]),
    );
    fetchCategories.mockRejectedValue(new Error("categories down"));

    render(await HomePage(params("es")));

    expect(screen.getByTestId("best-sellers")).toHaveAttribute("data-count", "1");
  });

  describe("latest posts (blog, spec 2026-09-24 §8)", () => {
    function post(slug: string, locales: readonly ("es" | "en")[]) {
      return publicBlogPostSummarySchema.parse({
        id: uuid(),
        slug,
        category: "PEPTIDES",
        publishedAt: "2026-09-20T10:00:00.000Z",
        coverUrl: null,
        translations: locales.map((locale) => ({
          locale,
          title: `${slug} ${locale}`,
          excerpt: "Excerpt",
          coverAlt: "",
        })),
      });
    }

    it("reads four posts in the ACTIVE locale — the API filters Spanish-only posts out of /en", async () => {
      render(await HomePage(params("en")));

      expect(fetchBlogPosts).toHaveBeenCalledWith({ locale: "en", limit: 4 });
    });

    it("is hidden entirely when nothing is published", async () => {
      render(await HomePage(params("es")));

      expect(screen.queryByTestId("home-blog")).toBeNull();
      expect(screen.queryByText("homeTitle")).toBeNull();
    });

    it("is hidden, and nothing else is, when the blog read fails", async () => {
      fetchBlogPosts.mockRejectedValue(new Error("blog down"));
      fetchProducts.mockResolvedValue(
        catalog([makeProduct({ slug: "creatine", es: "Creatina", en: "Creatine" })]),
      );

      render(await HomePage(params("es")));

      expect(screen.queryByTestId("home-blog")).toBeNull();
      expect(screen.getByTestId("best-sellers")).toHaveAttribute("data-count", "1");
    });

    it("renders a card per post, a link to /blog, and sits before the FAQ", async () => {
      fetchBlogPosts.mockResolvedValue({
        items: [post("uno", ["es"]), post("dos", ["es", "en"])],
        nextCursor: null,
        hasMore: false,
      });

      const { container } = render(await HomePage(params("es")));

      const section = screen.getByTestId("home-blog");
      expect(section.querySelectorAll("[data-testid='blog-card']")).toHaveLength(2);
      expect(within(section).getByRole("link", { name: /viewAll/ })).toHaveAttribute("href", "/blog");
      expect(screen.getByRole("heading", { name: "uno es" })).toBeInTheDocument();

      const sections = [...container.querySelectorAll("section")];
      const faqIndex = sections.findIndex((node) => node.textContent?.includes("faqTitle"));
      expect(sections.indexOf(section)).toBeLessThan(faqIndex);
    });
  });
});
