import { describe, expect, it, vi } from "vitest";

/**
 * Locale routing, the CSRF token, and the maintenance gate.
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
 *
 * MAINTENANCE MODE (§2 of the 2026-09-15 spec) is the THIRD thing, and its own
 * failure modes are worse than silent — wrong in either direction is either an
 * outage nobody wanted or a maintenance flag that does not actually gate
 * anything. `isMaintenanceModeOn` and session decoding are mocked at the
 * module boundary, exactly as `next-intl/middleware` already is; what these
 * tests pin is `middleware.ts`'s OWN decision given those two inputs.
 */

const { createMiddleware, intlHandler } = vi.hoisted(() => {
  const intlHandler = vi.fn();
  return { createMiddleware: vi.fn(() => intlHandler), intlHandler };
});

vi.mock("next-intl/middleware", () => ({ default: createMiddleware }));

const { isMaintenanceModeOn } = vi.hoisted(() => ({
  isMaintenanceModeOn: vi.fn<() => Promise<boolean>>(async () => false),
}));

vi.mock("@/lib/maintenance", () => ({
  isMaintenanceModeOn: () => isMaintenanceModeOn(),
}));

const { readSessionFrom } = vi.hoisted(() => ({
  readSessionFrom: vi.fn<() => Promise<{ role: string } | null>>(async () => null),
}));

vi.mock("@/lib/session/read", () => ({
  readSessionFrom: () => readSessionFrom(),
  sessionSecret: () => "a".repeat(32),
}));

const { NextRequest, NextResponse } = await import("next/server");
intlHandler.mockImplementation(() => NextResponse.next());

const middleware = (await import("@/middleware")).default;
const { config } = await import("@/middleware");
const { routing } = await import("@/i18n/routing");

/** Next compiles the matcher as a path pattern; this is the equivalent test. */
function matches(pathname: string): boolean {
  return new RegExp(`^${config.matcher}$`).test(pathname);
}

function requestFor(pathname: string): InstanceType<typeof NextRequest> {
  return new NextRequest(new URL(pathname, "https://shop.test"));
}

describe("middleware", () => {
  it("IS next-intl's middleware, configured from the shared routing", () => {
    // Not a lookalike: `routing` is the single source of the locale list, the
    // default locale and the prefix strategy, shared with `@nexum/i18n`.
    expect(createMiddleware).toHaveBeenCalledWith(routing);
    expect(routing.alternateLinks).toBe(false);
    expect(middleware).toBeTypeOf("function");
  });

  it("laisse chaque page annoncer ses traductions réellement publiées", async () => {
    const { default: createIntl } = await vi.importActual<typeof import("next-intl/middleware")>("next-intl/middleware");
    const handle = createIntl(routing);
    for (const path of ["/fr/comment-lire-un-coa", "/es/blog/bpc-157", "/fr/buy/belgium/reta"]) {
      expect(handle(requestFor(path)).headers.get("link")).toBeNull();
    }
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
    // The container probe: if maintenance mode could reach it, the
    // orchestrator would restart the storefront in a loop (2026-11-03).
    expect(matches("/api/health")).toBe(false);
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

describe("middleware — language negotiation", () => {
  it("hides the browser's language from next-intl, so `/` opens in English", async () => {
    isMaintenanceModeOn.mockResolvedValue(false);
    intlHandler.mockClear();

    await middleware(
      new NextRequest(new URL("/", "https://shop.test"), {
        headers: { "accept-language": "es-ES,es;q=0.9" },
      }),
    );

    const seen: unknown = intlHandler.mock.calls.at(-1)?.[0];
    if (!(seen instanceof NextRequest)) throw new Error("next-intl was not handed a NextRequest");
    expect(seen.headers.get("accept-language")).toBeNull();
    expect(seen.nextUrl.pathname).toBe("/");
  });

  it("keeps the visitor's own language choice — the NEXT_LOCALE cookie", async () => {
    isMaintenanceModeOn.mockResolvedValue(false);
    intlHandler.mockClear();

    await middleware(
      new NextRequest(new URL("/", "https://shop.test"), {
        headers: { "accept-language": "fr-FR", cookie: "NEXT_LOCALE=es" },
      }),
    );

    const seen: unknown = intlHandler.mock.calls.at(-1)?.[0];
    if (!(seen instanceof NextRequest)) throw new Error("next-intl was not handed a NextRequest");
    expect(seen.cookies.get("NEXT_LOCALE")?.value).toBe("es");
  });
});

describe("middleware — maintenance mode", () => {
  it("passes an ordinary request straight through when maintenance is off", async () => {
    isMaintenanceModeOn.mockResolvedValue(false);

    const response = await middleware(requestFor("/products"));

    expect(response.status).toBe(200);
    expect(intlHandler).toHaveBeenCalled();
  });

  it("answers a 503 maintenance page when maintenance is on and the caller is anonymous", async () => {
    isMaintenanceModeOn.mockResolvedValue(true);
    readSessionFrom.mockResolvedValue(null);

    const response = await middleware(requestFor("/products"));

    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("3600");
    expect(response.headers.get("content-type")).toContain("text/html");
    const body = await response.text();
    expect(body).toContain("Nexum Labs");
  });

  it("answers in English by default and Spanish under the /es prefix", async () => {
    isMaintenanceModeOn.mockResolvedValue(true);
    readSessionFrom.mockResolvedValue(null);

    const en = await middleware(requestFor("/products"));
    expect(await en.text()).toContain("Back shortly");

    const es = await middleware(requestFor("/es/products"));
    expect(await es.text()).toContain("Volvemos enseguida");
  });

  it("lets a STAFF session through, unmodified from the ordinary path", async () => {
    isMaintenanceModeOn.mockResolvedValue(true);
    readSessionFrom.mockResolvedValue({ role: "STAFF" });

    const response = await middleware(requestFor("/products"));

    expect(response.status).toBe(200);
    expect(intlHandler).toHaveBeenCalled();
  });

  it("lets an ADMIN session through", async () => {
    isMaintenanceModeOn.mockResolvedValue(true);
    readSessionFrom.mockResolvedValue({ role: "ADMIN" });

    const response = await middleware(requestFor("/products"));

    expect(response.status).toBe(200);
  });

  it("still blocks an ordinary CUSTOMER session — the bypass is a role, not merely a session", async () => {
    isMaintenanceModeOn.mockResolvedValue(true);
    readSessionFrom.mockResolvedValue({ role: "CUSTOMER" });

    const response = await middleware(requestFor("/products"));

    expect(response.status).toBe(503);
  });

  it("degrades a broken session read to NOT privileged, never to a 500", async () => {
    isMaintenanceModeOn.mockResolvedValue(true);
    readSessionFrom.mockRejectedValue(new Error("SESSION_SECRET is missing"));

    const response = await middleware(requestFor("/products"));

    expect(response.status).toBe(503);
  });

  it("never gates /sign-in — it is the only way a fresh STAFF session gets minted", async () => {
    isMaintenanceModeOn.mockResolvedValue(true);
    readSessionFrom.mockResolvedValue(null);

    expect((await middleware(requestFor("/sign-in"))).status).toBe(200);
    expect((await middleware(requestFor("/es/sign-in"))).status).toBe(200);
    // The default locale's own prefix is a real URL too (next-intl redirects it).
    expect((await middleware(requestFor("/en/sign-in"))).status).toBe(200);
  });

  it("never gates /checkout/processing — a customer may already have paid", async () => {
    isMaintenanceModeOn.mockResolvedValue(true);
    readSessionFrom.mockResolvedValue(null);

    expect((await middleware(requestFor("/checkout/processing"))).status).toBe(200);
  });

  it("DOES gate /checkout itself — no charge has happened yet", async () => {
    isMaintenanceModeOn.mockResolvedValue(true);
    readSessionFrom.mockResolvedValue(null);

    expect((await middleware(requestFor("/checkout"))).status).toBe(503);
  });
});
