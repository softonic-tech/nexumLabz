import type { MetadataRoute } from "next";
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
export default function robots(): MetadataRoute.Robots {
  const origin = siteOrigin();

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/cart", "/checkout", "/en/cart", "/en/checkout", "/fr/cart", "/fr/checkout"],
      },
    ],
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
