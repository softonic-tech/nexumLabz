import type { NextRequest } from "next/server";
import { isStorefrontLocale } from "@nexum/i18n";
import { fetchAllBlogPosts } from "@/lib/api";
import { blogTranslation } from "@/lib/catalog/view";
import { absoluteUrl, blogFeedUrl } from "@/lib/site";

/**
 * The blog as an RSS feed, one per language: `/rss/es.xml`, `/rss/fr.xml`, ….
 *
 * A feed is how a reader, an aggregator or a search engine learns of a new
 * post without re-crawling the blog. A post appears only in the feeds of the
 * languages it exists in (decision D8c), like its sitemap entries.
 *
 * OUTSIDE `[locale]`, with the language in the file name: the locale
 * middleware skips any path containing a dot, so `/es/blog/rss.xml` would
 * never be routed to a locale at all.
 */
export const revalidate = 900;

/** Enough for a reader to catch up; the blog itself lists everything. */
const FEED_SIZE = 50;

function escapeXml(text: string): string {
  return text.replace(/[<>&'"]/g, (char) => `&#${String(char.charCodeAt(0))};`);
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const locale = file.endsWith(".xml") ? file.slice(0, -".xml".length) : "";
  if (!isStorefrontLocale(locale)) return new Response("Not found", { status: 404 });

  // A blog that cannot be read is an empty feed, not an error a reader retries.
  const posts = await fetchAllBlogPosts({ locale }).catch(() => []);
  const items = [...posts]
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, FEED_SIZE)
    .flatMap((post) => {
      const copy = blogTranslation(post, locale);
      if (copy === undefined) return [];
      const url = absoluteUrl(locale, `/blog/${post.slug}`);
      return [
        [
          "<item>",
          `<title>${escapeXml(copy.title)}</title>`,
          `<link>${escapeXml(url)}</link>`,
          `<guid isPermaLink="true">${escapeXml(url)}</guid>`,
          `<pubDate>${new Date(post.publishedAt).toUTCString()}</pubDate>`,
          `<description>${escapeXml(copy.excerpt)}</description>`,
          "</item>",
        ].join(""),
      ];
    });

  const blogUrl = absoluteUrl(locale, "/blog");
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>',
    "<title>Nexum Labs — Blog</title>",
    `<link>${escapeXml(blogUrl)}</link>`,
    `<atom:link href="${escapeXml(blogFeedUrl(locale))}" rel="self" type="application/rss+xml"/>`,
    "<description>Nexum Labs</description>",
    `<language>${locale}</language>`,
    ...items,
    "</channel></rss>",
  ].join("");

  return new Response(body, {
    headers: {
      "content-type": "application/rss+xml; charset=utf-8",
      "cache-control": "public, max-age=900",
    },
  });
}
