import { describe, expect, it, vi } from "vitest";

/**
 * Locale routing, and the one line that decides which requests get it.
 *
 * TWO THINGS LIVE IN `middleware.ts` AND BOTH FAIL SILENTLY.
 *
 * The middleware itself must be next-intl's, built from OUR shared `routing`.
 * Anything else — a hand-rolled redirect, a second routing object — would still
 * serve pages, and the drift would show up as `/en` resolving to Spanish copy or
 * as a locale cookie nobody sets.
 *
 * The MATCHER decides which paths it runs on, and both directions of a mistake
 * are quiet. Too narrow, and a route stops being locale-prefixed: it renders,
 * in the wrong language. Too wide, and it swallows `/api/*` and `/_next/*` —
 * the route handlers and every static asset start 307-redirecting to `/es/...`,
 * which breaks the storefront's own revalidation endpoint and its images.
 *
 * The matcher is asserted as a REGEX because that is what it is: Next compiles
 * this pattern and tests request paths against it, so testing it the same way
 * is testing the actual decision rather than a paraphrase of it.
 */

const { createMiddleware } = vi.hoisted(() => ({
  createMiddleware: vi.fn(() => vi.fn()),
}));

vi.mock("next-intl/middleware", () => ({ default: createMiddleware }));

import middleware, { config } from "@/middleware";
import { routing } from "@/i18n/routing";

/** Next compiles the matcher as a path pattern; this is the equivalent test. */
function matches(pathname: string): boolean {
  return new RegExp(`^${config.matcher}$`).test(pathname);
}

describe("middleware", () => {
  it("IS next-intl's middleware, configured from the shared routing", () => {
    // Not a lookalike: `routing` is the single source of the locale list, the
    // default locale and the prefix strategy, shared with `@nexum/i18n`.
    expect(createMiddleware).toHaveBeenCalledWith(routing);
    expect(middleware).toBeTypeOf("function");
  });

  it("runs on the pages that must be locale-prefixed", () => {
    for (const pathname of [
      "/",
      "/products",
      "/products/creatine-monohydrate",
      "/en/products",
      "/cart",
      "/checkout/processing",
      "/contact",
    ]) {
      expect(matches(pathname), pathname).toBe(true);
    }
  });

  it("never runs on the storefront's own route handlers", () => {
    // `/api/revalidate` is called by the platform API with a signed body. A
    // locale redirect in front of it would answer 307 and the revalidation would
    // silently never happen — the catalog would just look stale.
    expect(matches("/api/revalidate")).toBe(false);
    expect(matches("/api")).toBe(false);
  });

  it("never runs on Next's own internals", () => {
    expect(matches("/_next/static/chunks/main.js")).toBe(false);
    expect(matches("/_vercel/insights/script.js")).toBe(false);
  });

  it("never runs on a path that names a file", () => {
    // Anything with a dot: `/favicon.ico`, `/robots.txt`, `/sitemap.xml`,
    // `/hero-image.png`. A redirect here turns every static asset into a 307.
    for (const pathname of [
      "/favicon.ico",
      "/robots.txt",
      "/sitemap.xml",
      "/hero-image.png",
      "/carousel/carousel (1).png",
    ]) {
      expect(matches(pathname), pathname).toBe(false);
    }
  });
});
