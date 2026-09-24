import Image from "next/image";
import type { Locale, PublicBlogPostSummary } from "@nexum/contracts";
import { Link } from "@/i18n/navigation";
import { blogTranslation, formatPostDate } from "@/lib/catalog/view";

/**
 * One post on a card: cover, category chip, title, excerpt, date.
 *
 * PURE: props in, markup out. It never fetches and reads no provider, so the
 * home section and `/blog` render it identically, and it stays a server
 * component (no `"use client"`) — the carousel around it is CSS scroll-snap,
 * which needs no JavaScript.
 *
 * Renders NOTHING for a post with no translation in `locale` (decision D8c).
 * The API already filters the list by locale; this is the belt to that brace,
 * so a card can never show Spanish copy on `/en`.
 */
interface BlogCardProps {
  post: PublicBlogPostSummary;
  locale: Locale;
  /** Already translated — see `blogCategoryLabels`. */
  categoryLabel: string;
}

export function BlogCard({ post, locale, categoryLabel }: BlogCardProps) {
  const copy = blogTranslation(post, locale);
  if (copy === undefined) return null;

  return (
    <article className="bcard" data-testid="blog-card">
      <Link href={`/blog/${post.slug}`} className="bcard__link">
        <div className="bcard__media">
          {post.coverUrl === null ? (
            <span className="bcard__placeholder" aria-hidden="true" />
          ) : (
            <Image
              src={post.coverUrl}
              alt={copy.coverAlt}
              fill
              className="object-cover"
              sizes="(max-width: 760px) 90vw, (max-width: 1040px) 45vw, 300px"
            />
          )}
        </div>
        <div className="bcard__body">
          <span className="bcard__chip">{categoryLabel}</span>
          <h3 className="bcard__title">{copy.title}</h3>
          <p className="bcard__excerpt">{copy.excerpt}</p>
          <time className="bcard__date" dateTime={post.publishedAt}>
            {formatPostDate(post.publishedAt, locale)}
          </time>
        </div>
      </Link>
    </article>
  );
}
