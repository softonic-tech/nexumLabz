import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The sitemap and robots.txt.
 *
 * WordPress emitted both. After the cutover nothing did, and a headless Next
 * storefront has no crawlable index of its own catalog — every product link
 * lives behind a client-rendered grid. These are the files that make the catalog
 * discoverable at all, so the properties worth pinning are: it covers the WHOLE
 * catalog, it covers BOTH locales, and it never fails a build.
 */

const { fetchAllProducts, fetchAllBlogPosts, fetchCertificates, fetchCategories } = vi.hoisted(() => ({
  fetchAllProducts: vi.fn(),
  fetchAllBlogPosts: vi.fn(),
  fetchCertificates: vi.fn(),
  fetchCategories: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ fetchAllProducts, fetchAllBlogPosts, fetchCertificates, fetchCategories }));

import sitemap from "./sitemap";
import robots from "./robots";

beforeEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = "https://shop.test";
  fetchAllProducts.mockReset().mockResolvedValue([]);
  fetchAllBlogPosts.mockReset().mockResolvedValue([]);
  fetchCertificates.mockReset().mockResolvedValue([]);
  fetchCategories.mockReset().mockResolvedValue([]);
});

afterEach(() => {
  delete process.env.NEXT_PUBLIC_SITE_URL;
});

describe("sitemap", () => {
  it("lists a category page only when a shopper would find products in it", async () => {
    const category = (slug: string, productCount: number) => ({
      id: slug,
      slug,
      name: { es: slug },
      sortOrder: 0,
      productCount,
    });
    fetchCategories.mockResolvedValue([category("metabolico", 3), category("vacia", 0)]);

    const urls = (await sitemap()).map((entry) => entry.url);

    expect(urls).toContain("https://shop.test/categories/metabolico");
    expect(urls).toContain("https://shop.test/fr/categories/metabolico");
    expect(urls).not.toContain("https://shop.test/categories/vacia");
  });

  it("lists every static route in BOTH locales", async () => {
    const entries = await sitemap();
    const urls = entries.map((entry) => entry.url);

    // `as-needed` prefixing: English at the root, Spanish under /es.
    expect(urls).toContain("https://shop.test/");
    // A prefixed home has no trailing slash: `/es/` only redirects to `/es`.
    expect(urls).toContain("https://shop.test/es");
    expect(urls).toContain("https://shop.test/products");
    expect(urls).toContain("https://shop.test/es/products");
  });

  it("pages the API to exhaustion rather than taking the first 100", async () => {
    // `fetchAllProducts` follows `nextCursor`; a sitemap that silently stops at
    // product 100 is worse than none, because it looks complete.
    fetchAllProducts.mockResolvedValue([{ slug: "creatine", variants: [], media: [] }, { slug: "omega-3", variants: [], media: [] }]);

    const urls = (await sitemap()).map((entry) => entry.url);

    expect(fetchAllProducts).toHaveBeenCalledTimes(1);
    expect(urls).toContain("https://shop.test/products/creatine");
    expect(urls).toContain("https://shop.test/es/products/omega-3");
  });

  it("declares hreflang alternates in all storefront locales", async () => {
    fetchAllProducts.mockResolvedValue([{ slug: "creatine", variants: [], media: [] }]);
    const entry = (await sitemap()).find(
      (row) => row.url === "https://shop.test/products/creatine",
    );

    expect(entry?.alternates?.languages).toEqual({
      es: "https://shop.test/es/products/creatine",
      en: "https://shop.test/products/creatine",
      fr: "https://shop.test/fr/products/creatine",
      nl: "https://shop.test/nl/products/creatine",
      "x-default": "https://shop.test/products/creatine",
    });
  });

  it("still emits the static routes when the catalog read fails", async () => {
    // Throwing here would fail the whole build over a transient catalog read,
    // and a sitemap with the marketing pages beats a deploy that did not happen.
    fetchAllProducts.mockRejectedValue(new Error("ECONNREFUSED"));

    const urls = (await sitemap()).map((entry) => entry.url);

    expect(urls).toContain("https://shop.test/products");
    expect(urls.some((url) => url.includes("/products/"))).toBe(false);
  });

  it("ranks product pages above marketing pages", async () => {
    fetchAllProducts.mockResolvedValue([{ slug: "creatine", variants: [], media: [] }]);
    const entries = await sitemap();

    const product = entries.find((row) => row.url.endsWith("/products/creatine"));
    const terms = entries.find((row) => row.url.endsWith("/terms"));

    expect(product?.priority).toBeGreaterThan(terms?.priority ?? 1);
  });
});

describe("sitemap — SEO landing pages", () => {
  it("lists each localized page at its own address in each locale, with matching alternates", async () => {
    const entries = await sitemap();
    const legit = entries.find((row) => row.url === "https://shop.test/fr/est-nexumlabs-fiable");

    expect(entries.map((row) => row.url)).toContain("https://shop.test/is-nexumlabs-legit");
    expect(entries.map((row) => row.url)).not.toContain("https://shop.test/fr/is-nexumlabs-legit");
    expect(legit?.alternates?.languages?.["nl"]).toBe("https://shop.test/nl/is-nexumlabs-betrouwbaar");
  });

  it("lists every country page in every locale", async () => {
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls).toContain("https://shop.test/buy/belgium");
    expect(urls).toContain("https://shop.test/fr/buy/luxembourg");
  });

  it("lists the dosage pages of a product with more than one dosage", async () => {
    fetchAllProducts.mockResolvedValue([
      {
        slug: "reta",
        media: [],
        variants: [
          { id: "a", image: { url: "https://media.test/reta-10.jpg" }, sku: "R-10", isActive: true, price: { gross: 100 }, name: { es: "10 mg" } },
          { id: "b", sku: "R-20", isActive: true, price: { gross: 200 }, name: { es: "20 mg" } },
        ],
      },
    ]);
    const entries = await sitemap();
    const urls = entries.map((entry) => entry.url);
    expect(entries.find((entry) => entry.url === "https://shop.test/fr/products/reta/10-mg")?.images).toEqual(["https://media.test/reta-10.jpg"]);
    expect(urls).toContain("https://shop.test/products/reta/10-mg");
    expect(urls).toContain("https://shop.test/nl/products/reta/20-mg");
  });

  it("lists the analysis pages, and survives a failed certificate read", async () => {
    fetchCertificates.mockResolvedValue([
      { id: "c1", lotCode: "RET15-001", product: { slug: "reta", translations: [] } },
    ]);
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls).toContain("https://shop.test/coa/reta");
    expect(urls).toContain("https://shop.test/es/coa/reta/ret15-001");

    fetchCertificates.mockRejectedValue(new Error("ECONNREFUSED"));
    expect((await sitemap()).map((entry) => entry.url)).toContain("https://shop.test/coa");
  });
});

describe("sitemap — blog (spec 2026-09-24 §8)", () => {
  function post(slug: string, locales: readonly string[]) {
    return {
      slug,
      publishedAt: "2026-09-20T10:00:00.000Z",
      translations: locales.map((locale) => ({ locale })),
    };
  }

  it("lists /blog in all storefront locales", async () => {
    const urls = (await sitemap()).map((entry) => entry.url);

    expect(urls).toContain("https://shop.test/blog");
    expect(urls).toContain("https://shop.test/es/blog");
    expect(urls).toContain("https://shop.test/fr/blog");
    expect(urls).toContain("https://shop.test/nl/blog");
  });

  it("lists a bilingual post in both locales, with both as alternates", async () => {
    fetchAllBlogPosts.mockResolvedValue([post("bilingue", ["es", "en"])]);

    const entries = await sitemap();
    const spanish = entries.find((row) => row.url === "https://shop.test/es/blog/bilingue");

    expect(entries.map((row) => row.url)).toContain("https://shop.test/blog/bilingue");
    expect(spanish?.alternates?.languages).toEqual({
      es: "https://shop.test/es/blog/bilingue",
      en: "https://shop.test/blog/bilingue",
      "x-default": "https://shop.test/blog/bilingue",
    });
    expect(spanish?.lastModified).toBeUndefined();
  });

  it("lists a Spanish-only post ONLY in Spanish, with no English alternate (D8c)", async () => {
    fetchAllBlogPosts.mockResolvedValue([post("solo-espanol", ["es"])]);

    const entries = await sitemap();
    const urls = entries.map((row) => row.url);
    const spanish = entries.find((row) => row.url === "https://shop.test/es/blog/solo-espanol");

    expect(urls).not.toContain("https://shop.test/blog/solo-espanol");
    expect(spanish?.alternates?.languages).toEqual({ es: "https://shop.test/es/blog/solo-espanol" });
  });

  it("still emits everything else when the blog read fails", async () => {
    fetchAllBlogPosts.mockRejectedValue(new Error("ECONNREFUSED"));
    fetchAllProducts.mockResolvedValue([{ slug: "creatine", variants: [], media: [] }]);

    const urls = (await sitemap()).map((entry) => entry.url);

    expect(urls).toContain("https://shop.test/products/creatine");
    expect(urls).toContain("https://shop.test/blog");
  });
});

describe("robots", () => {
  it("points crawlers at the sitemap it would otherwise have to guess", () => {
    expect(robots().sitemap).toBe("https://shop.test/sitemap.xml");
  });

  it("keeps per-visitor pages out of the index, in every locale", () => {
    // An indexed checkout URL turns up in search results as a broken page for
    // everyone but the person whose session created it.
    const { rules } = robots();
    const rule = Array.isArray(rules) ? rules.at(0) : rules;
    const disallow = rule?.disallow ?? [];

    expect(disallow).toContain("/cart");
    expect(disallow).toContain("/checkout");
    for (const locale of ["es", "en", "fr", "nl"]) {
      expect(disallow).toContain(`/${locale}/cart`);
      expect(disallow).toContain(`/${locale}/checkout`);
    }
    expect(disallow).toContain("/api/");
  });
});
