import type { Locale, PublicBlogPost } from "@nexum/contracts";
import { blogTranslation } from "@/lib/catalog/view";
import { absoluteUrl } from "@/lib/site";

/**
 * schema.org `BlogPosting` for a post page — the pattern of
 * `product-json-ld.tsx`, for the same reasons:
 *
 *  - SERVER-RENDERED (no `"use client"`): structured data injected after
 *    hydration is read inconsistently by crawlers and not at all by those that
 *    do not run JavaScript.
 *  - BUILT AS AN OBJECT AND SERIALISED BY `JSON.stringify`, with `<` escaped
 *    again, so a title containing `</script>` cannot close the tag.
 *
 * Renders nothing when the post has no copy in `locale` (D8c) — the page 404s
 * in that case anyway.
 */
interface BlogPostJsonLdProps {
  post: PublicBlogPost;
  locale: Locale;
}

export function BlogPostJsonLd({ post, locale }: BlogPostJsonLdProps) {
  const copy = blogTranslation(post, locale);
  if (copy === undefined) return null;

  const url = absoluteUrl(locale, `/blog/${post.slug}`);
  const description = copy.metaDescription ?? copy.excerpt;

  const payload = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: copy.title,
    ...(description.length > 0 ? { description } : {}),
    url,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    inLanguage: locale,
    datePublished: post.publishedAt,
    ...(post.coverUrl === null ? {} : { image: [post.coverUrl] }),
    author: { "@type": "Organization", name: "Nexum Labs" },
    publisher: { "@type": "Organization", name: "Nexum Labs" },
  };

  return (
    <script
      type="application/ld+json"
      // Safe for the reason given in the module note: every value is escaped by
      // `JSON.stringify`, and `<` is escaped again so no value can close the tag.
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(payload).replace(/</g, "\\u003c"),
      }}
    />
  );
}
