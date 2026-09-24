import {
  REVALIDATE_TAG_BLOG,
  blogPostListQuerySchema,
  publicBlogPostListResponseSchema,
  publicBlogPostSchema,
  slugSchema,
  type Locale,
  type PublicBlogPost,
  type PublicBlogPostListResponse,
  type PublicBlogPostSummary,
} from "@nexum/contracts";
import type { z } from "zod";

import { ApiError, apiRequest } from "./http";

/**
 * The public blog — spec 2026-09-24 §8.
 *
 * Every response is parsed against a `@nexum/contracts` schema, like the
 * catalog client beside it; nothing here declares what a post is.
 *
 * Tagged `blog`, not `products`: the API enqueues a `storefront.revalidate`
 * with this tag on every publish, unpublish, edit and delete, so a post change
 * lands immediately and a product change does not needlessly purge the blog.
 */

/** Same ceiling as the catalog: it bounds a MISSED revalidation, nothing more. */
export const BLOG_REVALIDATE_SECONDS = 60;

/** The API's `limit` ceiling on `GET /v1/blog/posts`. */
export const BLOG_MAX_PAGE_SIZE = 50;

/** A guard against a server that reports `hasMore` forever, not a business limit. */
const MAX_BLOG_PAGES = 100;

export type BlogListOptions = Partial<z.input<typeof blogPostListQuerySchema>>;

export interface BlogFetchOptions {
  readonly signal?: AbortSignal;
}

/**
 * One page of published posts, newest first.
 *
 * `locale` FILTERS (decision D8c): `/en` passes `en` and gets only the posts
 * that have an English version. Omitting it returns every published post.
 */
export async function fetchBlogPosts(
  options: BlogListOptions = {},
  fetchOptions: BlogFetchOptions = {},
): Promise<PublicBlogPostListResponse> {
  const query = blogPostListQuerySchema.parse(options);

  const { data } = await apiRequest({
    path: "/blog/posts",
    schema: publicBlogPostListResponseSchema,
    query: {
      ...(query.locale === undefined ? {} : { locale: query.locale }),
      ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
      limit: query.limit,
    },
    revalidate: BLOG_REVALIDATE_SECONDS,
    tags: [REVALIDATE_TAG_BLOG],
    ...(fetchOptions.signal === undefined ? {} : { signal: fetchOptions.signal }),
  });

  return data;
}

/**
 * EVERY published post, following `nextCursor` to exhaustion — for the
 * sitemap and `generateStaticParams`, which must not silently stop at page one
 * (the same reasoning as `fetchAllProducts`).
 */
export async function fetchAllBlogPosts(
  options: { readonly locale?: Locale } = {},
  fetchOptions: BlogFetchOptions = {},
): Promise<readonly PublicBlogPostSummary[]> {
  const collected: PublicBlogPostSummary[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < MAX_BLOG_PAGES; page += 1) {
    const result = await fetchBlogPosts(
      {
        ...(options.locale === undefined ? {} : { locale: options.locale }),
        limit: BLOG_MAX_PAGE_SIZE,
        ...(cursor === undefined ? {} : { cursor }),
      },
      fetchOptions,
    );
    collected.push(...result.items);
    if (!result.hasMore || result.nextCursor === null) break;
    cursor = result.nextCursor;
  }

  return collected;
}

/**
 * One published post, or null when there is no such post — or, with `locale`,
 * when the post has no translation in it (D8c). Null rather than a throw for
 * the one status that means "not here", so the page can call `notFound()`;
 * any other failure still throws, so an outage never renders as a tidy 404.
 */
export async function fetchBlogPostBySlug(
  slug: string,
  options: { readonly locale?: Locale } & BlogFetchOptions = {},
): Promise<PublicBlogPost | null> {
  if (!slugSchema.safeParse(slug).success) return null;

  try {
    const { data } = await apiRequest({
      path: `/blog/posts/${encodeURIComponent(slug)}`,
      schema: publicBlogPostSchema,
      ...(options.locale === undefined ? {} : { query: { locale: options.locale } }),
      revalidate: BLOG_REVALIDATE_SECONDS,
      tags: [REVALIDATE_TAG_BLOG],
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    return data;
  } catch (error: unknown) {
    if (error instanceof ApiError && error.isNotFound) return null;
    throw error;
  }
}
