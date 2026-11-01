import {
  publicBlogPostSchema,
  publicBlogPostSummarySchema,
  type Locale,
  type PublicBlogPost,
  type PublicBlogPostSummary,
} from "@nexum/contracts";

/**
 * Blog fixtures, PARSED through the published contract rather than cast — the
 * rule `catalog-fixtures.ts` follows: a fixture that drifts from the contract
 * fails in the test that uses it, not silently passes against a shape the API
 * cannot send.
 */
let nextId = 0;
function uuid(): string {
  nextId += 1;
  return `00000000-0000-4000-9000-${String(nextId).padStart(12, "0")}`;
}

export interface BlogFixtureOptions {
  readonly slug?: string;
  readonly locales?: readonly Locale[];
  readonly coverUrl?: string | null;
  readonly category?: "PEPTIDES" | "RESEARCH_GUIDES" | "NEWS";
  readonly publishedAt?: string;
}

const COPY: Readonly<Record<Locale, { title: string; excerpt: string; coverAlt: string }>> = {
  es: { title: "Qué es BPC-157", excerpt: "Una introducción al péptido.", coverAlt: "Vial de BPC-157" },
  en: { title: "What is BPC-157", excerpt: "An introduction to the peptide.", coverAlt: "BPC-157 vial" },
  fr: { title: "Qu’est-ce que le BPC-157 ?", excerpt: "Introduction à ce peptide.", coverAlt: "Flacon de BPC-157" },
  nl: { title: "Wat is BPC-157?", excerpt: "Een introductie tot het peptide.", coverAlt: "Flacon BPC-157" },
};

export function makeBlogSummary(options: BlogFixtureOptions = {}): PublicBlogPostSummary {
  return publicBlogPostSummarySchema.parse({
    id: uuid(),
    slug: options.slug ?? "que-es-bpc-157",
    category: options.category ?? "PEPTIDES",
    publishedAt: options.publishedAt ?? "2026-09-20T10:00:00.000Z",
    coverUrl: options.coverUrl === undefined ? null : options.coverUrl,
    translations: (options.locales ?? ["es"]).map((locale) => ({ locale, ...COPY[locale] })),
  });
}

export function makeBlogPost(options: BlogFixtureOptions = {}): PublicBlogPost {
  const summary = makeBlogSummary(options);
  return publicBlogPostSchema.parse({
    ...summary,
    translations: summary.translations.map((translation) => ({
      ...translation,
      bodyHtml: `<h2>${translation.locale}</h2><p>Body<script>alert(1)</script></p>`,
      metaTitle: null,
      metaDescription: null,
    })),
  });
}
