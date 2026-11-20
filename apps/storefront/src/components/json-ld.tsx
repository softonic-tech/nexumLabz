import type { FaqEntry } from "@/components/faq-accordion";

/**
 * One schema.org block in the server-rendered HTML.
 *
 * `dangerouslySetInnerHTML` is the only way to emit JSON-LD — React would
 * HTML-escape the JSON and no parser would read it. It is safe because the
 * payload is an object serialised by `JSON.stringify`, and `<` is escaped again
 * so no value can close the tag (see `product-json-ld.tsx`).
 */
export function JsonLd({ data }: { readonly data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}

/** `FAQPage` for questions that are visible on the page it is rendered into. */
export function faqPageSchema(entries: readonly FaqEntry[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: entries.map((entry) => ({
      "@type": "Question",
      name: entry.question,
      acceptedAnswer: { "@type": "Answer", text: entry.answer },
    })),
  };
}

export interface Crumb {
  readonly name: string;
  /** Absolute URL (`absoluteUrl`). */
  readonly url: string;
}

/**
 * `BreadcrumbList`: the trail a search result shows in place of the raw URL.
 * In order, from the home page to the page itself.
 */
export function breadcrumbSchema(crumbs: readonly Crumb[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: crumb.url,
    })),
  };
}
