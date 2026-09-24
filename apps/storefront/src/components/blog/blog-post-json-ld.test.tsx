import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeBlogPost } from "@/test/blog-fixtures";
import { BlogPostJsonLd } from "./blog-post-json-ld";

function payloadOf(container: HTMLElement): Record<string, unknown> {
  const script = container.querySelector('script[type="application/ld+json"]');
  const parsed: unknown = JSON.parse(script?.innerHTML ?? "null");
  if (typeof parsed !== "object" || parsed === null) throw new Error("no JSON-LD");
  return Object.fromEntries(Object.entries(parsed));
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = "https://shop.test";
});

afterEach(() => {
  delete process.env.NEXT_PUBLIC_SITE_URL;
});

describe("BlogPostJsonLd", () => {
  it("emits a BlogPosting in the page's own language", () => {
    const post = makeBlogPost({ locales: ["es", "en"], coverUrl: "https://cdn.test/c.webp" });

    const payload = payloadOf(render(<BlogPostJsonLd post={post} locale="en" />).container);

    expect(payload).toMatchObject({
      "@type": "BlogPosting",
      headline: "What is BPC-157",
      description: "An introduction to the peptide.",
      url: "https://shop.test/en/blog/que-es-bpc-157",
      inLanguage: "en",
      datePublished: "2026-09-20T10:00:00.000Z",
      image: ["https://cdn.test/c.webp"],
    });
  });

  it("escapes < so a title cannot close the script tag", () => {
    const post = makeBlogPost();
    const hostile = {
      ...post,
      translations: post.translations.map((t) => ({ ...t, title: "</script><img src=x>" })),
    };

    const { container } = render(<BlogPostJsonLd post={hostile} locale="es" />);

    expect(container.querySelector("script")?.innerHTML).not.toContain("</script>");
    expect(container.querySelector("img")).toBeNull();
  });

  it("renders nothing in a locale the post does not exist in", () => {
    const { container } = render(<BlogPostJsonLd post={makeBlogPost()} locale="en" />);

    expect(container).toBeEmptyDOMElement();
  });
});
