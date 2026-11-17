import type { MetadataRoute } from "next";
import { STOREFRONT_LOCALES } from "@nexum/i18n";
import { siteOrigin } from "@/lib/site";

/**
 * `robots.txt`.
 *
 * Another thing WordPress used to serve. Two rules earn their place:
 *
 *  * the `Sitemap:` line, without which a crawler has to guess the sitemap's
 *    location — and the whole point of adding one is that it be found;
 *  * `/checkout` and `/cart` disallowed. Both reflect one visitor's basket, and
 *    an indexed checkout URL turns up in search results as a broken page for
 *    everyone but the person whose session created it. `/api/` is disallowed for
 *    the same reason a crawler has no business exercising a route handler.
 */
const AI_CRAWLERS = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "PerplexityBot", "Google-Extended"];

const PRIVATE_PATHS = [
  "/api/",
  "/cart",
  "/checkout",
  ...STOREFRONT_LOCALES.flatMap((locale) => [`/${locale}/cart`, `/${locale}/checkout`]),
];

export default function robots(): MetadataRoute.Robots {
  const origin = siteOrigin();

  return {
    rules: [
      // NAMED, though `*` already allows them: an assistant's crawler that
      // finds no rule of its own often assumes it is unwelcome, and these are
      // the crawlers behind the answers people now ask instead of searching.
      { userAgent: AI_CRAWLERS, allow: "/", disallow: PRIVATE_PATHS },
      {
        userAgent: "*",
        allow: "/",
        // Every locale's prefix, derived rather than listed, so a new language
        // (or a change of default) cannot leave its checkout indexable. The
        // default locale's prefix is included too: `/en/checkout` is a real
        // URL that redirects to `/checkout`.
        disallow: PRIVATE_PATHS,
      },
    ],
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
