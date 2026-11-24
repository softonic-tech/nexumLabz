import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import {
  publicCertificateSchema,
  publicProductSchema,
  type ProductKind,
  type Promotion,
  type PublicCertificate,
  type PublicPackComponent,
  type PublicProduct,
} from "@nexum/contracts";

import esMessages from "../../../../../messages/es.json";
import enMessages from "../../../../../messages/en.json";

/**
 * The product detail page.
 *
 * These tests pin down everything a catalog shape change could silently break:
 * per-locale copy resolution, integer-minor-unit prices going through
 * `@nexum/money` rather than a divide, media alt text as a per-locale record,
 * and — the most consequential of them — the fact that the CART TAKES A VARIANT
 * ID. A product-level add has no single price to charge and would make every
 * size but the default unbuyable.
 */

const {
  fetchProductBySlug,
  fetchAllProducts,
  fetchProductAddOns,
  fetchProductPackComponents,
  fetchProducts,
  fetchCertificates,
  fetchCurrentPromotion,
} = vi.hoisted(() => ({
  fetchCertificates: vi.fn(async (): Promise<PublicCertificate[]> => []),
  // No promotion unless a test runs one.
  fetchCurrentPromotion: vi.fn(async (): Promise<Promotion | null> => null),
  fetchProductBySlug: vi.fn(),
  fetchAllProducts: vi.fn(),
  fetchProductAddOns: vi.fn(async () => []),
  // Typed explicitly for the same reason `fetchProducts` below is: an
  // inferred `() => Promise<never[]>` would narrow every later
  // `mockResolvedValue([...])` with real fixture products to `never`.
  fetchProductPackComponents: vi.fn(async (): Promise<PublicPackComponent[]> => []),
  // Related products' list call. Defaults to an empty page so every
  // existing fixture (none of which sets `categories`) never reaches this
  // path at all — see the "related products" describe block below for the
  // one that does. Typed explicitly so a later `mockResolvedValue` with real
  // fixture products is not narrowed to `never[]` from this empty default.
  fetchProducts: vi.fn(async (): Promise<{ items: PublicProduct[]; nextCursor: string | null }> => ({
    items: [],
    nextCursor: null,
  })),
}));

// NAMES EVERY EXPORT THIS PAGE'S TREE IMPORTS, including `fetchProductAddOns`
// which `lib/catalog/add-ons.ts` reaches for, `fetchProductPackComponents`
// which `lib/catalog/pack-components.ts` reaches for, and `fetchProducts`,
// which the page now calls for the related-products section. A factory that
// omits one does not return undefined — the import THROWS — so a fixture that
// ever grows a category would take this whole suite down rather than fail one
// assertion.
vi.mock("@/lib/api", () => ({
  fetchAllBlogPosts: vi.fn(async () => []),
  fetchProductBySlug,
  fetchAllProducts,
  fetchProductAddOns,
  fetchProductPackComponents,
  fetchProducts,
  // Read in the browser by the spec block's free-shipping line. Null = no
  // store-wide threshold, so the line stays absent in this suite.
  fetchFreeShippingThreshold: vi.fn(async () => null),
  // The link to the product's own analysis pages. Empty register = no link.
  fetchCertificates,
  fetchCurrentPromotion,
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...p}>
      {children}
    </a>
  ),
  // The related-products grid renders `QuickAddButton` on each card, which
  // reads this — see `@/components/cart-provider` below for why the cart
  // itself is stubbed here too.
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  // Resolves to `namespace.key`, not to the bare key. A server `t()` that
  // reached for the wrong namespace would still return a plausible-looking
  // string under a bare-key stub, so the namespace is pinned in the value the
  // assertion sees. The COPY itself is asserted against the real catalogues.
  getTranslations: vi.fn(async ({ namespace }: { locale: string; namespace: string }) =>
    Object.assign((key: string): string => `${namespace}.${key}`, {
      // Arrays (the product FAQ) come from the REAL Spanish catalogue.
      raw: (key: string): unknown => {
        const catalogue: Readonly<Record<string, unknown>> = esMessages;
        const section = catalogue[namespace];
        return typeof section === "object" && section !== null && key in section
          ? (section as Readonly<Record<string, unknown>>)[key]
          : [];
      },
    }),
  ),
}));

class NotFoundSignal extends Error {}

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new NotFoundSignal("NEXT_NOT_FOUND");
  },
}));

/**
 * The page renders the REAL buy column now, so the cart hook has to exist —
 * `useCart` throws outside its provider by design. Mocking the module rather
 * than wrapping in a provider keeps this suite about the PAGE: what it fetches,
 * which locale it resolves and which variant the buy column ends up targeting.
 */
const { addMock, addPackMock } = vi.hoisted(() => ({
  addMock: vi.fn(async () => {}),
  addPackMock: vi.fn(async () => {}),
}));

vi.mock("@/components/cart-provider", () => ({
  useCart: () => ({ add: addMock, addPack: addPackMock }),
  MAX_LINE_QUANTITY: 99,
  MAX_PACK_QUANTITY: 10,
}));

import ProductPage, { generateMetadata, generateStaticParams, revalidate } from "./page";
import DosagePage, { generateMetadata as generateDosageMetadata } from "./[dosage]/page";

const ISO = "2026-01-01T00:00:00.000Z";

let nextId = 0;
function uuid(): string {
  nextId += 1;
  return `00000000-0000-4000-8000-${String(nextId).padStart(12, "0")}`;
}

interface BatchSpec {
  readonly lotCode: string;
  readonly purityPercent: number;
  readonly testMethod: string;
}

interface VariantSpec {
  readonly gross: number;
  readonly available: number;
  readonly isActive?: boolean;
  /** Per-locale option label. Null (the default) means "nothing to choose". */
  readonly name?: Record<string, string> | null;
  /** This variant's own photograph. Absent means it relies on the gallery. */
  readonly image?: { readonly url: string; readonly alt: Record<string, string> };
  /** Absent (the default) means this variant carries no batch record at all. */
  readonly batch?: BatchSpec;
}

/** Built through the contract's parser so a drifting fixture fails loudly here. */
function makeProduct(options: {
  slug?: string;
  variants?: readonly VariantSpec[];
  media?: readonly { url: string; alt: Record<string, string> }[];
  categories?: readonly { slug: string; name: Record<string, string> }[];
  /** Defaults to "Creatina Monohidrato" / "Creatine Monohydrate". */
  name?: { es: string; en: string };
  /** SIMPLE (the default) or PACK. */
  kind?: ProductKind;
  /** The pack's components, as thin refs. Empty (the default) for every non-PACK fixture. */
  packComponents?: readonly {
    id: string;
    slug: string;
    sortOrder: number;
    variantId: string;
  }[];
  /** The product offers its certificate (uploaded AND shown). False by default. */
  hasCoa?: boolean;
}): PublicProduct {
  const productId = uuid();
  const slug = options.slug ?? "creatine-monohydrate";
  const variants = options.variants ?? [{ gross: 3450, available: 5 }];
  const name = options.name ?? { es: "Creatina Monohidrato", en: "Creatine Monohydrate" };

  return publicProductSchema.parse({
    id: productId,
    slug,
    status: "ACTIVE",
    taxClass: "STANDARD",
    translations: [
      {
        locale: "es",
        name: name.es,
        shortDescription: "Pureza verificada por LC-MS.",
        description: "Creatina monohidrato micronizada de grado farmacéutico.",
      },
      {
        locale: "en",
        name: name.en,
        shortDescription: "Purity verified by LC-MS.",
        description: "Pharmaceutical-grade micronised creatine monohydrate.",
      },
    ],
    variants: variants.map((variant) => {
      const variantId = uuid();
      const net = Math.round(variant.gross / 1.21);
      return {
        id: variantId,
        productId,
        sku: `SKU-${variantId.slice(-4)}`,
        name: variant.name ?? null,
        options: {},
        price: {
          currency: "EUR",
          net,
          tax: variant.gross - net,
          gross: variant.gross,
          compareAtGross: null,
          taxRateBps: 2100,
        },
        weightGrams: 300,
        inventory: {
          variantId,
          available: variant.available,
          allowBackorder: false,
        },
        batch:
          variant.batch === undefined
            ? null
            : {
                id: uuid(),
                lotCode: variant.batch.lotCode,
                purityPercent: variant.batch.purityPercent,
                testedAt: ISO,
                testMethod: variant.batch.testMethod,
                expiresAt: null,
              },
        image:
          variant.image === undefined
            ? null
            : {
                id: uuid(),
                url: variant.image.url,
                alt: variant.image.alt,
                width: 800,
                height: 800,
                sortOrder: 0,
              },
        isActive: variant.isActive ?? true,
        version: 0,
      };
    }),
    media: (options.media ?? []).map((asset, index) => ({
      id: uuid(),
      url: asset.url,
      alt: asset.alt,
      width: 800,
      height: 800,
      sortOrder: index,
    })),
    categories: (options.categories ?? []).map((category, index) => ({
      id: uuid(),
      slug: category.slug,
      name: category.name,
      sortOrder: index,
    })),
    restrictedCountries: [],
    kind: options.kind ?? "SIMPLE",
    packComponents: options.packComponents ?? [],
    hasCoa: options.hasCoa ?? false,
    createdAt: ISO,
    updatedAt: ISO,
    deletedAt: null,
  });
}

function params(locale: string, slug = "creatine-monohydrate") {
  return { params: Promise.resolve({ locale, slug }) };
}

/**
 * The page composes a CLIENT component (`ProductPurchasePanel`) that reads
 * `useTranslations`, so the tree needs a real message provider. Real messages,
 * not stubs: the panel's stock line is copy a customer reads, and asserting
 * against a key would let an untranslated key ship.
 */
function renderPage(element: React.ReactElement, locale: "es" | "en" = "es") {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "es" ? esMessages : enMessages}
    >
      {element}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  addMock.mockImplementation(async () => {});
  addPackMock.mockImplementation(async () => {});
  fetchProducts.mockImplementation(async () => ({ items: [], nextCursor: null }));
  fetchProductPackComponents.mockImplementation(async () => []);
});

describe("ProductPage", () => {
  it("keeps the 60-second ISR window", () => {
    expect(revalidate).toBe(60);
  });

  it("renders the Spanish translation and a comma-decimal price at /", async () => {
    fetchProductBySlug.mockResolvedValue(makeProduct({}));

    renderPage(await ProductPage(params("es")), "es");

    expect(screen.getByRole("heading", { name: "Creatina Monohidrato" })).toBeInTheDocument();
    expect(screen.getByText("Pureza verificada por LC-MS.")).toBeInTheDocument();
    // 3450 minor units formatted through @nexum/money for es-ES.
    expect(screen.getByTestId("selected-price")).toHaveTextContent("34,50");
  });

  it("renders the English translation and en-IE formatting at /en", async () => {
    fetchProductBySlug.mockResolvedValue(makeProduct({}));

    renderPage(await ProductPage(params("en")), "en");

    expect(screen.getByRole("heading", { name: "Creatine Monohydrate" })).toBeInTheDocument();
    expect(screen.getByText("Purity verified by LC-MS.")).toBeInTheDocument();
    expect(screen.getByText(/34\.50/)).toBeInTheDocument();
  });

  it("asks the shopper's eight questions after the description (client requests, 2026-11-03 and 2026-11-17)", async () => {
    fetchProductBySlug.mockResolvedValue(makeProduct({}));

    renderPage(await ProductPage(params("es")), "es");

    const faq = screen.getByTestId("product-faq");
    // The store's eight, after the two this product answers from its own data
    // (its price, its analyses — one variant, so no dosage question).
    expect(faq.querySelectorAll("details")).toHaveLength(10);
    expect(faq).toHaveTextContent("¿El precio es por vial?");
    expect(faq).toHaveTextContent("¿Hacéis envíos a toda Europa?");
    expect(faq).toHaveTextContent("¿Vuestros péptidos son de alta calidad?");
    expect(faq).toHaveTextContent("¿Es para uso humano?");
    // Pickup points only: home delivery is no longer promised here.
    expect(faq).toHaveTextContent("InPost, Mondial Relay o UPS");
    expect(faq).not.toHaveTextContent("domicilio");
  });

  it("shows the 2x1 notice under the price while the promotion runs", async () => {
    fetchProductBySlug.mockResolvedValue(makeProduct({}));
    fetchCurrentPromotion.mockResolvedValueOnce({
      kind: "BUY_ONE_GET_ONE",
      startsAt: "2026-11-17T00:00:00.000Z",
      endsAt: "2026-12-17T22:59:59.000Z",
    });

    renderPage(await ProductPage(params("es")), "es");

    expect(screen.getByTestId("promo-product-notice")).toHaveTextContent("compra 1 y llévate 2");
  });

  it("shows no 2x1 notice when no promotion runs", async () => {
    fetchProductBySlug.mockResolvedValue(makeProduct({}));

    renderPage(await ProductPage(params("es")), "es");

    expect(screen.queryByTestId("promo-product-notice")).not.toBeInTheDocument();
  });

  it("hands the cart a VARIANT id, preferring one that is actually in stock", async () => {
    const product = makeProduct({
      variants: [
        { gross: 3450, available: 0 },
        { gross: 4950, available: 7 },
      ],
    });
    fetchProductBySlug.mockResolvedValue(product);

    renderPage(await ProductPage(params("es")), "es");

    const stocked = product.variants[1];
    await userEvent.click(screen.getByTestId("add-to-cart"));
    expect(addMock).toHaveBeenCalledWith(stocked?.id ?? "", 1);
    // The headline price follows the variant that is actually sellable.
    expect(screen.getByTestId("selected-price")).toHaveTextContent("49,50");
  });

  it("still shows a sold-out product with its price", async () => {
    fetchProductBySlug.mockResolvedValue(
      makeProduct({ variants: [{ gross: 3450, available: 0 }] }),
    );

    renderPage(await ProductPage(params("es")), "es");

    expect(screen.getByTestId("selected-price")).toHaveTextContent("34,50");
    expect(screen.getByTestId("add-to-cart")).toBeInTheDocument();
  });

  it("uses the locale-keyed media alt text", async () => {
    fetchProductBySlug.mockResolvedValue(
      makeProduct({
        media: [{ url: "https://cdn.test/creatine.png", alt: { es: "Bote", en: "Tub" } }],
      }),
    );

    renderPage(await ProductPage(params("en")), "en");

    expect(screen.getByAltText("Tub")).toBeInTheDocument();
  });

  it("falls back to the wordmark when the product has no media", async () => {
    fetchProductBySlug.mockResolvedValue(makeProduct({}));

    renderPage(await ProductPage(params("es")), "es");

    expect(screen.getByText("NEXUM LABS")).toBeInTheDocument();
  });

  it("leads with a single variant's own photo — it starts already chosen", async () => {
    // UN-REVERSED. A single-variant product has no real choice to make (item
    // 1b), so `hasChosen` is true from the first render and the hero already
    // reflects the one variant that exists — its own photograph, when it has
    // one, is more specific than the product's gallery shot, not a competing
    // answer to the same question.
    fetchProductBySlug.mockResolvedValue(
      makeProduct({
        media: [{ url: "https://cdn.test/gallery.png", alt: { es: "Bote", en: "Tub" } }],
        variants: [
          { gross: 3450, available: 5, image: { url: "https://cdn.test/vial-10.png", alt: { es: "Vial de 10 mg", en: "10 mg vial" } } },
        ],
      }),
    );

    renderPage(await ProductPage(params("es")), "es");

    expect(screen.getByAltText("Vial de 10 mg")).toBeInTheDocument();
    expect(screen.queryByAltText("Bote")).not.toBeInTheDocument();
  });

  it("falls back to the product's primary image when the variant has none", async () => {
    fetchProductBySlug.mockResolvedValue(
      makeProduct({
        media: [{ url: "https://cdn.test/gallery.png", alt: { es: "Bote", en: "Tub" } }],
        variants: [{ gross: 3450, available: 5 }],
      }),
    );

    renderPage(await ProductPage(params("es")), "es");

    expect(screen.getByAltText("Bote")).toBeInTheDocument();
  });

  it("swaps the hero once a different variant is chosen, at page level", async () => {
    // UN-REVERSED, PINNED AT PAGE LEVEL. Nothing is chosen on first paint for a
    // multi-variant product (item 1b), so the hero starts on the product's own
    // photo; clicking a size both swaps the hero to that variant's own photo
    // and moves the price — one selection, crossing the client/server boundary
    // with no second fetch, driving both columns.
    fetchProductBySlug.mockResolvedValue(
      makeProduct({
        media: [{ url: "https://cdn.test/gallery.png", alt: { es: "Bote", en: "Tub" } }],
        variants: [
          { gross: 3450, available: 5, name: { es: "10 mg", en: "10 mg" }, image: { url: "https://cdn.test/vial-10.png", alt: { es: "Vial de 10 mg", en: "10 mg vial" } } },
          { gross: 5900, available: 3, name: { es: "20 mg", en: "20 mg" }, image: { url: "https://cdn.test/vial-20.png", alt: { es: "Vial de 20 mg", en: "20 mg vial" } } },
        ],
      }),
    );

    renderPage(await ProductPage(params("es")), "es");
    expect(screen.getByAltText("Bote")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /20 mg/ }));

    // The hero followed the click onto the chosen variant's own photograph.
    expect(screen.getByAltText("Vial de 20 mg")).toBeInTheDocument();
    expect(screen.queryByAltText("Bote")).not.toBeInTheDocument();
    // The price followed the same click.
    expect(screen.getByTestId("selected-price")).toHaveTextContent("59,00");
  });

  it("keeps the OG share image at PRODUCT level — a crawler has no selection", async () => {
    fetchProductBySlug.mockResolvedValue(
      makeProduct({
        media: [{ url: "https://cdn.test/gallery.png", alt: { es: "Bote", en: "Tub" } }],
        variants: [
          { gross: 3450, available: 5, image: { url: "https://cdn.test/vial-10.png", alt: { es: "Vial", en: "Vial" } } },
        ],
      }),
    );

    const metadata = await generateMetadata(params("en"));

    expect(metadata.openGraph?.images).toEqual([
      { url: "https://cdn.test/gallery.png", width: 800, height: 800, alt: "Tub" },
    ]);
  });

  it("renders notFound() for an unknown slug", async () => {
    fetchProductBySlug.mockResolvedValue(null);

    await expect(ProductPage(params("es", "nope"))).rejects.toBeInstanceOf(NotFoundSignal);
  });

  it("titles the page with the active locale's name and transactional verb", async () => {
    fetchProductBySlug.mockResolvedValue(makeProduct({}));

    const metadata = await generateMetadata(params("en"));
    // The localized "Buy {name}" pattern, not the bare name.
    expect(metadata.title).toBe("product.buyTitle");
    expect(metadata.description).toBe("Purity verified by LC-MS.");
    // WordPress used to synthesise the share card; nothing did after the
    // cutover, and a link with no preview is a link nobody clicks.
    expect(metadata.openGraph?.title).toBe("product.buyTitle");
  });

  it("titles a missing product from the catalogue, never a hardcoded English word", async () => {
    fetchProductBySlug.mockResolvedValue(null);

    // A <title> is not a private fallback: it is the browser tab, the history
    // entry and the share card for the URL before `notFound()` resolves. This
    // one was the literal "Product", served on /es.
    await expect(generateMetadata(params("es", "nope"))).resolves.toEqual({
      title: "products.notFoundTitle",
    });
    await expect(generateMetadata(params("en", "nope"))).resolves.toEqual({
      title: "products.notFoundTitle",
    });
  });

  it("carries the missing-product title in BOTH catalogues", () => {
    // The mock above proves the page asks the catalogue; this proves the
    // catalogue answers, in both languages. A key that resolves to itself in
    // production is the same bug wearing a different string.
    expect(esMessages.products.notFoundTitle).toBe("Producto no encontrado");
    expect(enMessages.products.notFoundTitle).toBe("Product not found");
  });

  it("pre-renders every catalog slug — the WHOLE catalog, not the first page", async () => {
    // `fetchAllProducts`, not `fetchProducts({ limit: 100 })`: the list route is
    // cursor-paginated with a hard ceiling of 100, so a single call silently
    // stopped pre-rendering at product 101.
    fetchAllProducts.mockResolvedValue([
      makeProduct({ slug: "creatine" }),
      makeProduct({ slug: "omega-3" }),
    ]);

    await expect(generateStaticParams()).resolves.toEqual([
      { slug: "creatine" },
      { slug: "omega-3" },
    ]);
  });

  it("pre-renders nothing when the API is unreachable at build time", async () => {
    fetchAllProducts.mockRejectedValue(new Error("ECONNREFUSED"));

    await expect(generateStaticParams()).resolves.toEqual([]);
  });
});

describe("ProductPage — spec block (purity, form, dispatch, COA)", () => {
  it("renders the spec block for a standard product, with no certificate button by default", async () => {
    fetchProductBySlug.mockResolvedValue(makeProduct({}));

    renderPage(await ProductPage(params("es")), "es");

    expect(screen.getByTestId("product-specs")).toBeInTheDocument();
    expect(screen.getByTestId("spec-document")).toHaveTextContent(esMessages.product.unpublished);
    expect(screen.queryByRole("link", { name: esMessages.product.specs.coaLink })).not.toBeInTheDocument();
  });

  it("renders the spec block ONCE for a pack too", async () => {
    fetchProductBySlug.mockResolvedValue(makeProduct({ kind: "PACK" }));

    renderPage(await ProductPage(params("es")), "es");

    expect(screen.getAllByTestId("product-specs")).toHaveLength(1);
  });

  it("ne présente aucun résultat de lot comme un certificat publié", async () => {
    fetchProductBySlug.mockResolvedValue(
      makeProduct({
        variants: [
          {
            gross: 3450,
            available: 5,
            batch: { lotCode: "SPEC-LOT-1", purityPercent: 98.4, testMethod: "LC-MS" },
          },
        ],
      }),
    );

    renderPage(await ProductPage(params("es")), "es");

    expect(screen.getByTestId("spec-document")).toHaveTextContent(esMessages.product.unpublished);
    expect(screen.queryByText("SPEC-LOT-1", { exact: false })).not.toBeInTheDocument();
  });

  it("states same-day dispatch, from the one sitewide key", async () => {
    fetchProductBySlug.mockResolvedValue(makeProduct({}));

    renderPage(await ProductPage(params("es")), "es");

    expect(screen.getByTestId("spec-dispatch")).toHaveTextContent("El mismo día");
  });

  it("links the product's certificate through the API's stable redirect, never a signed URL", async () => {
    fetchProductBySlug.mockResolvedValue(
      makeProduct({ slug: "creatine-monohydrate", hasCoa: true }),
    );

    renderPage(await ProductPage(params("es")), "es");

    const href = new URL(
      screen.getByRole("link", { name: esMessages.product.specs.coaLink }).getAttribute("href") ?? "",
    );
    expect(href.pathname).toBe("/v1/products/creatine-monohydrate/coa");
    expect(href.search).toBe("");
  });

  it("hides the certificate button while the product does not offer one", async () => {
    fetchProductBySlug.mockResolvedValue(makeProduct({ hasCoa: false }));

    renderPage(await ProductPage(params("es")), "es");

    expect(screen.queryByRole("link", { name: esMessages.product.specs.coaLink })).not.toBeInTheDocument();
  });
});

describe("ProductPage — related products", () => {
  it("shows nothing when the product carries no category — there is no other signal to relate on", async () => {
    fetchProductBySlug.mockResolvedValue(makeProduct({}));

    renderPage(await ProductPage(params("es")), "es");

    expect(fetchProducts).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "product.relatedHeading" })).not.toBeInTheDocument();
  });

  it("fetches the SAME category the product itself carries, excluding the product from the results", async () => {
    const product = makeProduct({
      categories: [{ slug: "nootropicos", name: { es: "Nootrópicos", en: "Nootropics" } }],
    });
    fetchProductBySlug.mockResolvedValue(product);
    const other = makeProduct({
      slug: "other-nootropic",
      name: { es: "Otro Nootrópico", en: "Another Nootropic" },
    });
    // The API's own category filter is trusted, not re-checked here — the page
    // still has to exclude the current product ID from whatever comes back,
    // which is why the mock deliberately returns it as if the API had too.
    fetchProducts.mockResolvedValue({ items: [product, other], nextCursor: null });

    renderPage(await ProductPage(params("es")), "es");

    expect(fetchProducts).toHaveBeenCalledWith(
      expect.objectContaining({ category: "nootropicos", locale: "es" }),
    );
    await screen.findByRole("heading", { name: "product.relatedHeading" });
    // The related item is shown...
    expect(screen.getByRole("heading", { name: "Otro Nootrópico" })).toBeInTheDocument();
    // ...but the current product must never appear among its OWN "related"
    // items — its name is the page's own <h1>, not a second, related card.
    expect(screen.getAllByRole("heading", { name: "Creatina Monohidrato" })).toHaveLength(1);
  });

  it("degrades to no section at all when the related-products fetch fails — an upsell can never take down the page that sells", async () => {
    fetchProductBySlug.mockResolvedValue(
      makeProduct({ categories: [{ slug: "nootropicos", name: { es: "Nootrópicos", en: "Nootropics" } }] }),
    );
    fetchProducts.mockRejectedValue(new Error("ECONNREFUSED"));

    renderPage(await ProductPage(params("es")), "es");

    expect(screen.queryByRole("heading", { name: "product.relatedHeading" })).not.toBeInTheDocument();
  });
});

describe("ProductPage — PACK products", () => {
  const COMPONENT_A_ID = "10000000-0000-4000-8000-000000000001";
  const COMPONENT_A_VARIANT = "20000000-0000-4000-8000-000000000001";

  function makePack(overrides: Parameters<typeof makeProduct>[0] = {}) {
    return makeProduct({
      variants: [{ gross: 5499, available: 5 }],
      kind: "PACK",
      packComponents: [
        {
          id: COMPONENT_A_ID,
          slug: "creatina",
          sortOrder: 0,
          variantId: COMPONENT_A_VARIANT,
        },
      ],
      ...overrides,
    });
  }

  it("renders the pack purchase panel instead of the normal variant picker", async () => {
    fetchProductBySlug.mockResolvedValue(makePack());

    renderPage(await ProductPage(params("es")), "es");

    expect(screen.getByTestId("selected-price")).toHaveTextContent("54,99");
    expect(screen.getByTestId("add-pack-to-cart")).toBeInTheDocument();
    expect(screen.queryByTestId("add-to-cart")).not.toBeInTheDocument();
  });

  it("resolves and renders the pack's own components", async () => {
    // A DIFFERENT name from the pack host's own default ("Creatina
    // Monohidrato", the page's own <h1>) — asserting on a name that collides
    // with the heading cannot tell which one actually rendered.
    const omega3 = makeProduct({
      slug: "omega-3",
      name: { es: "Omega 3", en: "Omega 3" },
    });
    const omega3VariantId = omega3.variants[0]?.id;
    if (omega3VariantId === undefined) throw new Error("fixture");
    fetchProductPackComponents.mockResolvedValue([
      {
        product: omega3,
        variantId: omega3VariantId,
        quantity: 1,
        sortOrder: 0,
      },
    ]);
    fetchProductBySlug.mockResolvedValue(makePack());

    renderPage(await ProductPage(params("es")), "es");

    expect(await screen.findByText("Omega 3")).toBeInTheDocument();
    expect(fetchProductPackComponents).toHaveBeenCalledWith("creatine-monohydrate");
  });

  it("adds the PACK's own product id, never a component's variant id", async () => {
    fetchProductBySlug.mockResolvedValue(makePack());

    renderPage(await ProductPage(params("es")), "es");
    await userEvent.click(screen.getByTestId("add-pack-to-cart"));

    expect(addPackMock).toHaveBeenCalledWith(expect.any(String), 1);
    expect(addPackMock).not.toHaveBeenCalledWith(COMPONENT_A_VARIANT, expect.anything());
    expect(addMock).not.toHaveBeenCalled();
  });

  it("makes no pack-components request at all for an ordinary SIMPLE product", async () => {
    fetchProductBySlug.mockResolvedValue(makeProduct({}));

    renderPage(await ProductPage(params("es")), "es");

    expect(fetchProductPackComponents).not.toHaveBeenCalled();
  });
});

describe("ProductPage — dosage pages and analyses", () => {
  const dosed = () =>
    makeProduct({
      variants: [
        { gross: 3450, available: 5, name: { es: "10 mg", en: "10 mg" } },
        { gross: 4950, available: 5, name: { es: "20 mg", en: "20 mg" } },
      ],
    });

  function dosageParams(locale: string, dosage: string) {
    return { params: Promise.resolve({ locale, slug: "creatine-monohydrate", dosage }) };
  }

  it("links every dosage to its own page, so a crawler can reach them", async () => {
    fetchProductBySlug.mockResolvedValue(dosed());

    renderPage(await ProductPage(params("es")), "es");

    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toContain("/products/creatine-monohydrate/10-mg");
    expect(hrefs).toContain("/products/creatine-monohydrate/20-mg");
  });

  it("opens a dosage page with that dosage already chosen", async () => {
    fetchProductBySlug.mockResolvedValue(dosed());

    renderPage(await DosagePage(dosageParams("es", "20-mg")), "es");

    expect(screen.getByTestId("selected-price")).toHaveTextContent("49,50");
    expect(screen.getByRole("link", { name: /^20 mg ·/ })).toHaveAttribute("aria-current", "page");
  });

  it("answers 404 for a dosage the product does not have", async () => {
    fetchProductBySlug.mockResolvedValue(dosed());
    await expect(DosagePage(dosageParams("es", "99-mg"))).rejects.toBeInstanceOf(NotFoundSignal);
  });

  it("gives a dosage page its own canonical address", async () => {
    fetchProductBySlug.mockResolvedValue(dosed());
    const metadata = await generateDosageMetadata(dosageParams("en", "20-mg"));
    expect(String(metadata.alternates?.canonical)).toMatch(/\/products\/creatine-monohydrate\/20-mg$/);
  });

  it("links to the product's own analysis pages once a certificate is published", async () => {
    fetchProductBySlug.mockResolvedValue(makeProduct({}));
    fetchCertificates.mockResolvedValue([
      publicCertificateSchema.parse({
        id: "11111111-1111-4111-8111-111111111111",
        sample: "Creatine 300 g",
        lotCode: "CRE-001",
        purityPercent: 99.5,
        laboratory: "Janoshik",
        verificationKey: null,
        verificationUrl: null,
        fileType: "application/pdf",
        product: { slug: "creatine-monohydrate", translations: [{ locale: "es", name: "Creatina" }] },
      }),
    ]);

    renderPage(await ProductPage(params("es")), "es");

    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toContain("/coa/creatine-monohydrate");
  });
});
