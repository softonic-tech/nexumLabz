import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { makeBlogSummary } from "@/test/blog-fixtures";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { BlogCard } from "./blog-card";
import { blogCategoryLabels } from "./category-labels";

describe("BlogCard", () => {
  it("renders the cover, chip, title, excerpt and date in the active locale", () => {
    const post = makeBlogSummary({
      locales: ["es", "en"],
      coverUrl: "https://cdn.test/blog/cover.webp",
    });

    render(<BlogCard post={post} locale="en" categoryLabel="Peptides" />);

    expect(screen.getByRole("heading", { name: "What is BPC-157" })).toBeInTheDocument();
    expect(screen.getByText("An introduction to the peptide.")).toBeInTheDocument();
    expect(screen.getByText("Peptides")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "BPC-157 vial" })).toBeInTheDocument();
    const date = screen.getByText("20 Sept 2026");
    expect(date.tagName).toBe("TIME");
    expect(date).toHaveAttribute("dateTime", "2026-09-20T10:00:00.000Z");
  });

  it("links the whole card to the post, locale-aware", () => {
    render(<BlogCard post={makeBlogSummary()} locale="es" categoryLabel="Péptidos" />);

    expect(screen.getByRole("link")).toHaveAttribute("href", "/blog/que-es-bpc-157");
    expect(screen.getByText("20 sept 2026")).toBeInTheDocument();
  });

  it("draws the placeholder, not a broken image, when the post has no cover", () => {
    const { container } = render(
      <BlogCard post={makeBlogSummary({ coverUrl: null })} locale="es" categoryLabel="Péptidos" />,
    );

    expect(screen.queryByRole("img")).toBeNull();
    expect(container.querySelector(".bcard__placeholder")).not.toBeNull();
  });

  it("renders NOTHING for a post with no copy in this locale — never Spanish on /en (D8c)", () => {
    const { container } = render(
      <BlogCard post={makeBlogSummary({ locales: ["es"] })} locale="en" categoryLabel="Peptides" />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});

describe("blogCategoryLabels", () => {
  it("maps every category through the translator", () => {
    expect(blogCategoryLabels((key) => `t:${key}`)).toEqual({
      PEPTIDES: "t:categories.PEPTIDES",
      RESEARCH_GUIDES: "t:categories.RESEARCH_GUIDES",
      NEWS: "t:categories.NEWS",
    });
  });
});
