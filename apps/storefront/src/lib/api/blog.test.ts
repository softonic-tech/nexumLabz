import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchAllBlogPosts, fetchBlogPostBySlug, fetchBlogPosts } from "@/lib/api/blog";
import { makeBlogPost, makeBlogSummary } from "@/test/blog-fixtures";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const SUMMARY = makeBlogSummary();
const PAGE = { items: [SUMMARY], nextCursor: null, hasMore: false };

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = "https://api.test";
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.NEXT_PUBLIC_API_URL;
});

describe("fetchBlogPosts", () => {
  it("calls the public blog route, passing the locale FILTER when given", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(PAGE));
    vi.stubGlobal("fetch", fetchMock);

    await fetchBlogPosts({ locale: "en", limit: 4 });

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.test/v1/blog/posts?locale=en&limit=4");
  });

  it("omits the locale entirely when none is asked for", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(PAGE));
    vi.stubGlobal("fetch", fetchMock);

    await fetchBlogPosts();

    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.test/v1/blog/posts?limit=12");
  });

  it("caches on the blog tag, so a publish purges it and a product edit does not", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(PAGE));
    vi.stubGlobal("fetch", fetchMock);

    await fetchBlogPosts();

    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      next: { revalidate: 60, tags: ["blog"] },
    });
  });

  it("rejects a payload that carries a field the public contract does not have", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({ ...PAGE, items: [{ ...SUMMARY, coverObjectKey: "blog/x/y.webp" }] }),
      ),
    );

    await expect(fetchBlogPosts()).rejects.toThrow();
  });
});

describe("fetchAllBlogPosts", () => {
  it("follows the cursor to exhaustion at the API's page ceiling", async () => {
    const second = makeBlogSummary({ slug: "segundo" });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ items: [SUMMARY], nextCursor: SUMMARY.id, hasMore: true }))
      .mockResolvedValueOnce(jsonResponse({ items: [second], nextCursor: null, hasMore: false }));
    vi.stubGlobal("fetch", fetchMock);

    const posts = await fetchAllBlogPosts({ locale: "es" });

    expect(posts.map((post) => post.slug)).toEqual(["que-es-bpc-157", "segundo"]);
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain(`cursor=${SUMMARY.id}`);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("limit=50");
  });
});

describe("fetchBlogPostBySlug", () => {
  it("fetches one post, passing the locale so the API can 404 a missing translation", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(makeBlogPost()));
    vi.stubGlobal("fetch", fetchMock);

    const post = await fetchBlogPostBySlug("que-es-bpc-157", { locale: "en" });

    expect(post?.slug).toBe("que-es-bpc-157");
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://api.test/v1/blog/posts/que-es-bpc-157?locale=en",
    );
  });

  it("returns null on a 404", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({}, 404)));

    await expect(fetchBlogPostBySlug("nope")).resolves.toBeNull();
  });

  it("THROWS on a 500 — an outage must not render as 'post not found'", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({}, 500)));

    await expect(fetchBlogPostBySlug("que-es-bpc-157")).rejects.toThrow();
  });

  it("does not spend a request on a slug that cannot exist", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(makeBlogPost()));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchBlogPostBySlug("../../admin")).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
