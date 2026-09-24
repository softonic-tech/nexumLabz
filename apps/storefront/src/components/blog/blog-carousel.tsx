import type { BlogCategory, Locale, PublicBlogPostSummary } from "@nexum/contracts";
import { BlogCard } from "./blog-card";

/**
 * The home page's "latest posts" rail.
 *
 * THE BEST-SELLERS VIEWPORT, REUSED: `.carousel` / `.carousel__viewport` /
 * `.carousel__track` are the same scroll-snap classes `BestSellersCarousel`
 * renders, with a `--blog` modifier that sizes the cards — four per view on a
 * desktop, two on a tablet, and EXACTLY ONE under the mobile breakpoint, where
 * the client asked for a single card and a swipe for the next (spec 2026-09-24
 * §8). See `.carousel--blog` in globals.css for why one card is exact, not
 * "about one".
 *
 * A SERVER component: native scroll-snap is the whole interaction, so there
 * is no state and no effect to hydrate. The best-sellers arrows are hidden on
 * mobile anyway, and four cards on a desktop never overflow.
 */
interface BlogCarouselProps {
  posts: readonly PublicBlogPostSummary[];
  locale: Locale;
  categoryLabels: Readonly<Record<BlogCategory, string>>;
  /** Accessible name of the scrolling region. */
  label: string;
}

export function BlogCarousel({ posts, locale, categoryLabels, label }: BlogCarouselProps) {
  return (
    <div className="carousel carousel--blog">
      <div
        className="carousel__viewport"
        role="region"
        aria-label={label}
        // Focusable so a keyboard user can scroll the rail with the arrow keys.
        tabIndex={0}
      >
        <div className="carousel__track">
          {posts.map((post) => (
            <BlogCard
              key={post.id}
              post={post}
              locale={locale}
              categoryLabel={categoryLabels[post.category]}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
