import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeBlogPost, makeBlogSummary } from "@/test/blog-fixtures";
import esMessages from "../../../../messages/es.json";
import enMessages from "../../../../messages/en.json";

/**
 * `/blog` and `/blog/[slug]` — spec 2026-09-24 §8, decision D8c.
 *
 * What the pages own: the locale they ask the API for, the 404 in a locale a
 * post lacks, the hreflang alternates narrowed to the locales a post exists
 * in, and the body going through the sanitised-HTML path.
 */

const { fetchAllBlogPosts, fetchBlogPostBySlug } = vi.hoisted(() => ({
  fetchAllBlogPosts: vi.fn(),
  fetchBlogPostBySlug: vi.fn(),
}));

vi.mock("@/lib/api", () => ({ fetchAllBlogPosts, fetchBlogPostBySlug, fetchAllProducts: vi.fn(async () => []) }));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(
    async ({ namespace }: { locale: string; namespace: string }) =>
      (key: string): string =>
        `${namespace}.${key}`,
  ),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

class NotFoundSignal extends Error {}

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new NotFoundSignal("NEXT_NOT_FOUND");
  },
}));

import BlogIndexPage, { generateMetadata as indexMetadata } from "./page";
import BlogPostPage, { generateMetadata, generateStaticParams, revalidate } from "./[slug]/page";

function params(locale: string, slug = "que-es-bpc-157") {
  return { params: Promise.resolve({ locale, slug }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_SITE_URL = "https://shop.test";
  fetchAllBlogPosts.mockResolvedValue([]);
  fetchBlogPostBySlug.mockResolvedValue(null);
});

afterEach(() => {
  delete process.env.NEXT_PUBLIC_SITE_URL;
});

describe("/blog", () => {
  it("lists the active locale's posts — the API filter is what drops Spanish-only posts from /en", async () => {
    fetchAllBlogPosts.mockResolvedValue([makeBlogSummary({ locales: ["es", "en"] })]);

    render(await BlogIndexPage({ params: Promise.resolve({ locale: "en" }) }));

    expect(fetchAllBlogPosts).toHaveBeenCalledWith({ locale: "en" });
    expect(screen.getByRole("heading", { level: 1, name: "blog.indexTitle" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "What is BPC-157" })).toBeInTheDocument();
    expect(screen.getByText("blog.categories.PEPTIDES")).toBeInTheDocument();
  });

  it("says so when nothing is published", async () => {
    render(await BlogIndexPage({ params: Promise.resolve({ locale: "es" }) }));

    expect(screen.getByTestId("blog-empty")).toHaveTextContent("blog.empty");
  });

  it("declares both locales as alternates of the index", async () => {
    const metadata = await indexMetadata({ params: Promise.resolve({ locale: "en" }) });

    expect(metadata.alternates?.canonical).toBe("https://shop.test/blog");
    expect(metadata.alternates?.languages).toEqual({
      es: "https://shop.test/es/blog",
      en: "https://shop.test/blog",
      fr: "https://shop.test/fr/blog",
      nl: "https://shop.test/nl/blog",
      "x-default": "https://shop.test/blog",
    });
  });
});

describe("/blog/[slug]", () => {
  it("revalidates on the same ISR window as the catalog", () => {
    expect(revalidate).toBe(60);
  });

  it("asks the API for the post IN the active locale", async () => {
    fetchBlogPostBySlug.mockResolvedValue(makeBlogPost({ locales: ["es", "en"] }));

    render(await BlogPostPage(params("en")));

    expect(fetchBlogPostBySlug).toHaveBeenCalledWith("que-es-bpc-157", { locale: "en" });
    expect(screen.getByRole("heading", { level: 1, name: "What is BPC-157" })).toBeInTheDocument();
  });

  it("404s an unknown slug", async () => {
    await expect(BlogPostPage(params("es", "nope"))).rejects.toBeInstanceOf(NotFoundSignal);
  });

  it("404s a post with no translation in this locale, never falling back to Spanish (D8c)", async () => {
    // Belt and braces: even if the API answered, the page must not render
    // Spanish copy under an English URL.
    fetchBlogPostBySlug.mockResolvedValue(makeBlogPost({ locales: ["es"] }));

    await expect(BlogPostPage(params("en"))).rejects.toBeInstanceOf(NotFoundSignal);
  });

  it("renders the body through the sanitiser — no script survives", async () => {
    fetchBlogPostBySlug.mockResolvedValue(makeBlogPost({ locales: ["es"] }));

    const { container } = render(await BlogPostPage(params("es")));

    expect(container.querySelector(".rich-text h2")).toHaveTextContent("es");
    expect(container.innerHTML).not.toContain("alert(1)");
    expect(container.querySelector('script[type="application/ld+json"]')).not.toBeNull();
  });

  it("lists ONLY the locales the post exists in as hreflang alternates", async () => {
    fetchBlogPostBySlug.mockResolvedValue(makeBlogPost({ locales: ["es"] }));

    const metadata = await generateMetadata(params("es"));

    expect(metadata.alternates?.languages).toEqual({ es: "https://shop.test/es/blog/que-es-bpc-157" });
    expect(metadata.alternates?.canonical).toBe("https://shop.test/es/blog/que-es-bpc-157");
  });

  it("titles, describes and share-cards the page from the post", async () => {
    fetchBlogPostBySlug.mockResolvedValue(
      makeBlogPost({ locales: ["es", "en"], coverUrl: "https://cdn.test/c.webp" }),
    );

    const metadata = await generateMetadata(params("en"));

    expect(metadata.title).toBe("What is BPC-157");
    expect(metadata.description).toBe("An introduction to the peptide.");
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      images: [{ url: "https://cdn.test/c.webp", alt: "BPC-157 vial" }],
    });
    expect(metadata.alternates?.languages).toEqual({
      es: "https://shop.test/es/blog/que-es-bpc-157",
      en: "https://shop.test/blog/que-es-bpc-157",
      "x-default": "https://shop.test/blog/que-es-bpc-157",
    });
  });

  it("titles a missing post from the catalogue, in both languages", async () => {
    await expect(generateMetadata(params("en"))).resolves.toEqual({ title: "blog.notFoundTitle" });
    expect(esMessages.blog.notFoundTitle).toBe("Artículo no encontrado");
    expect(enMessages.blog.notFoundTitle).toBe("Article not found");
  });

  it("pre-renders a post only under the locales it exists in", async () => {
    fetchAllBlogPosts.mockResolvedValue([makeBlogSummary({ slug: "bilingue", locales: ["es", "en"] })]);

    await expect(generateStaticParams({ params: { locale: "en" } })).resolves.toEqual([
      { slug: "bilingue" },
    ]);
    expect(fetchAllBlogPosts).toHaveBeenCalledWith({ locale: "en" });
  });

  it("pre-renders nothing, rather than failing the build, when the API is down", async () => {
    fetchAllBlogPosts.mockRejectedValue(new Error("ECONNREFUSED"));

    await expect(generateStaticParams({ params: { locale: "es" } })).resolves.toEqual([]);
  });
});
