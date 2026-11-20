import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { fetchAllBlogPosts } from "@/lib/api";
import { pageMetadata } from "@/lib/page-metadata";
import { blogFeedUrl } from "@/lib/site";
import { BlogCard } from "@/components/blog/blog-card";
import { blogCategoryLabels } from "@/components/blog/category-labels";

/**
 * `/blog` — every published post in this locale, newest first.
 *
 * `locale` FILTERS (decision D8c): `/en/blog` lists only posts with an English
 * version. `revalidate` bounds a missed purge; the real invalidation is the
 * `blog` tag the API enqueues on every publish, edit, unpublish and delete.
 *
 * No try/catch, like `/bundles`: an unreachable API must not replace the last
 * good render with a false "no posts yet", so the error propagates and ISR
 * keeps serving what it had.
 */
export const revalidate = 60;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const t = await getTranslations({ locale: activeLocale, namespace: "blog" });
  const metadata = pageMetadata({
    locale: activeLocale,
    path: "/blog",
    title: t("indexTitle"),
    description: t("indexLede"),
  });
  return {
    ...metadata,
    // The feed, where a reader's browser or an aggregator looks for it.
    alternates: { ...metadata.alternates, types: { "application/rss+xml": blogFeedUrl(activeLocale) } },
  };
}

export default async function BlogIndexPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const t = await getTranslations({ locale: activeLocale, namespace: "blog" });

  const posts = await fetchAllBlogPosts({ locale: activeLocale });
  const labels = blogCategoryLabels(t);

  return (
    <section className="section wrap">
      <div className="sec-head">
        <div className="sec-head__txt">
          <span className="eyebrow">{t("homeEyebrow")}</span>
          <h1 className="h2">{t("indexTitle")}</h1>
          <p className="lede">{t("indexLede")}</p>
        </div>
      </div>
      {posts.length === 0 ? (
        <p className="text-muted" data-testid="blog-empty">
          {t("empty")}
        </p>
      ) : (
        <div className="blog-grid">
          {posts.map((post) => (
            <BlogCard
              key={post.id}
              post={post}
              locale={activeLocale}
              categoryLabel={labels[post.category]}
            />
          ))}
        </div>
      )}
    </section>
  );
}
