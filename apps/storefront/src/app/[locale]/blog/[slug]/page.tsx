import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { fetchAllBlogPosts, fetchAllProducts, fetchBlogPostBySlug } from "@/lib/api";
import { blogLocales, blogTranslation, formatPostDate } from "@/lib/catalog/view";
import { articleMentionsProduct, literatureFor } from "@/lib/catalog/research";
import { productName } from "@/lib/catalog/view";
import { shareCard } from "@/lib/page-metadata";
import { absoluteUrl, blogFeedUrl, localeAlternates } from "@/lib/site";
import { Link } from "@/i18n/navigation";
import { BlogPostJsonLd } from "@/components/blog/blog-post-json-ld";
import { JsonLd, breadcrumbSchema } from "@/components/json-ld";
import { blogCategoryLabels } from "@/components/blog/category-labels";
import { RichText } from "@/components/rich-text";

/**
 * `/blog/[slug]` — one published post.
 *
 * DECISION D8c DRIVES THREE THINGS HERE:
 *  - the page 404s in a locale the post has no translation for (the API
 *    answers 404 for `?locale=` it lacks; `blogTranslation` is the second
 *    check, and never falls back to another language);
 *  - `hreflang` alternates list ONLY the locales the post exists in, so a
 *    Spanish-only post does not advertise an English URL that 404s;
 *  - `generateStaticParams` pre-renders a post only under locales it has.
 *
 * The body renders through `RichText` — the same server-side
 * `sanitizeRichText` path products used to take (the API sanitised on
 * write; this is the render-side pass).
 */
export const revalidate = 60;

interface BlogPostPageProps {
  params: Promise<{ locale: string; slug: string }>;
}

export async function generateStaticParams({
  params,
}: {
  params: { locale: string };
}): Promise<{ slug: string }[]> {
  const locale = isStorefrontLocale(params.locale) ? params.locale : DEFAULT_STOREFRONT_LOCALE;
  try {
    const posts = await fetchAllBlogPosts({ locale });
    return posts.map((post) => ({ slug: post.slug }));
  } catch {
    // A build that cannot reach the API pre-renders nothing and falls back to
    // on-demand rendering, exactly as the product pages do.
    return [];
  }
}

export async function generateMetadata({ params }: BlogPostPageProps): Promise<Metadata> {
  const { locale, slug } = await params;
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const post = await fetchBlogPostBySlug(slug, { locale: activeLocale });
  const copy = post === null ? undefined : blogTranslation(post, activeLocale);

  if (post === null || copy === undefined) {
    const t = await getTranslations({ locale: activeLocale, namespace: "blog" });
    return { title: t("notFoundTitle") };
  }

  const title = copy.metaTitle ?? copy.title;
  const description = copy.metaDescription ?? copy.excerpt;
  const path = `/blog/${post.slug}`;

  return {
    title,
    description,
    alternates: {
      canonical: absoluteUrl(activeLocale, path),
      languages: localeAlternates(path, blogLocales(post)),
      types: { "application/rss+xml": blogFeedUrl(activeLocale) },
    },
    openGraph: {
      ...shareCard({ locale: activeLocale, url: absoluteUrl(activeLocale, path), title, description }),
      type: "article",
      publishedTime: post.publishedAt,
      ...(post.coverUrl === null
        ? {}
        : { images: [{ url: post.coverUrl, alt: copy.coverAlt.length > 0 ? copy.coverAlt : title }] }),
    },
  };
}

export default async function BlogPostPage({ params }: BlogPostPageProps) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const t = await getTranslations({ locale: activeLocale, namespace: "blog" });

  const post = await fetchBlogPostBySlug(slug, { locale: activeLocale });
  if (post === null) notFound();
  const copy = blogTranslation(post, activeLocale);
  if (copy === undefined) notFound();

  const products = await fetchAllProducts({ locale: activeLocale })
    .then((items) => items.filter((product) => articleMentionsProduct(copy.title, product, activeLocale)))
    .catch(() => []);
  const tProduct = await getTranslations({ locale: activeLocale, namespace: "product" });
  const studies = new Map(products.flatMap((product) => literatureFor(product).map((study) => [study.pmid, study] as const)));
  const categoryLabel = blogCategoryLabels(t)[post.category];

  return (
    <article className="section wrap">
      <BlogPostJsonLd post={post} locale={activeLocale} />
      <JsonLd
        data={breadcrumbSchema([
          { name: "Nexum Labs", url: absoluteUrl(activeLocale, "/") },
          { name: t("indexTitle"), url: absoluteUrl(activeLocale, "/blog") },
          { name: copy.title, url: absoluteUrl(activeLocale, `/blog/${post.slug}`) },
        ])}
      />
      <div className="blog-article">
        <Link href="/blog" className="link-arrow">
          ← {t("backToBlog")}
        </Link>
        <h1 className="h2" style={{ marginTop: "24px" }}>
          {copy.title}
        </h1>
        <div className="blog-article__meta">
          <span className="bcard__chip">{categoryLabel}</span>
          <time dateTime={post.publishedAt}>{formatPostDate(post.publishedAt, activeLocale)}</time>
        </div>
        {post.coverUrl === null ? null : (
          <div className="blog-article__cover">
            <Image
              src={post.coverUrl}
              alt={copy.coverAlt}
              fill
              priority
              sizes="(max-width: 800px) 100vw, 760px"
              className="object-cover"
            />
          </div>
        )}
        <p className="lede">{copy.excerpt}</p>
        <RichText description={copy.bodyHtml} contentsLabel={t("contents")} />
        {studies.size > 0 && (
          <section className="mt-8">
            <h2 className="font-semibold">{t("sources")}</h2>
            <ul className="mt-2 list-disc space-y-2 pl-5">
              {Array.from(studies.values(), (study) => (
                <li key={study.pmid}>
                  <a href={`https://pubmed.ncbi.nlm.nih.gov/${study.pmid}/`} className="text-accent hover:underline">
                    {tProduct(`studies.${study.pmid}`)} · {study.citation}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
        {products.length > 0 && (
          <nav aria-label={t("relatedProducts")} className="mt-8 border-t border-line pt-5">
            <h2 className="font-semibold">{t("relatedProducts")}</h2>
            {products.map((product) => (
              <Link key={product.id} href={`/products/${product.slug}`} className="mt-2 block text-accent hover:underline">
                {productName(product, activeLocale)}
              </Link>
            ))}
          </nav>
        )}
      </div>
    </article>
  );
}
