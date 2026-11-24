import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { slugSchema, type CategoryListItem, type Locale } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { fetchCategories, fetchProducts } from "@/lib/api";
import { JsonLd, breadcrumbSchema } from "@/components/json-ld";
import { ProductCatalog } from "@/components/product-catalog";
import { Link } from "@/i18n/navigation";
import { categoryName, pickTranslation } from "@/lib/catalog/view";
import { selectHomeCategories } from "@/lib/home";
import { pageMetadata } from "@/lib/page-metadata";
import { absoluteUrl } from "@/lib/site";

/**
 * One category, at an address of its own.
 *
 * `/products?category=<slug>` shows the same products, but a query string is a
 * filter on the catalog's address, not a page: it shares the catalog's
 * canonical, title and description, so no search can land on "the metabolic
 * peptides". This route is that landing page — its own title, description,
 * canonical, hreflang and sitemap entry — and every category link in the store
 * points here. The catalog's own pills keep filtering in place.
 */
export const revalidate = 60;

/** One page of results; `<ProductCatalog>` loads the rest on demand. */
const CATEGORY_PAGE_SIZE = 24;

interface CategoryPageProps {
  params: Promise<{ locale: string; slug: string }>;
}

interface ResolvedCategory {
  readonly locale: Locale;
  readonly category: CategoryListItem;
  /** Every category a shopper can browse, this one included, in the admin's order. */
  readonly categories: readonly CategoryListItem[];
}

/** The category of the URL, or undefined (404): unknown slug, or nothing to show in it. */
async function resolveCategory(params: CategoryPageProps["params"]): Promise<ResolvedCategory | undefined> {
  const { locale, slug } = await params;
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const parsed = slugSchema.safeParse(slug);
  if (!parsed.success) return undefined;

  const categories = selectHomeCategories(await fetchCategories({ locale: activeLocale }));
  const category = categories.find((entry) => entry.slug === parsed.data);
  return category === undefined ? undefined : { locale: activeLocale, category, categories };
}

export async function generateMetadata({ params }: CategoryPageProps): Promise<Metadata> {
  const resolved = await resolveCategory(params);
  if (resolved === undefined) return {};
  const t = await getTranslations({ locale: resolved.locale, namespace: "categories" });
  const name = categoryName(resolved.category, resolved.locale);
  return pageMetadata({
    locale: resolved.locale,
    path: `/categories/${resolved.category.slug}`,
    title: t("metaTitle", { name }),
    description: t.has(`guides.${resolved.category.slug}`)
      ? t(`guides.${resolved.category.slug}`)
      : t("metaDescription", { name, count: resolved.category.productCount }),
  });
}

export default async function CategoryPage({ params }: CategoryPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const resolved = await resolveCategory(params);
  if (resolved === undefined) notFound();

  const { category, categories } = resolved;
  const t = await getTranslations({ locale: resolved.locale, namespace: "categories" });
  const tProducts = await getTranslations({ locale: resolved.locale, namespace: "products" });
  const name = categoryName(category, resolved.locale);

  const page = await fetchProducts({
    sort: "manual",
    limit: CATEGORY_PAGE_SIZE,
    locale: resolved.locale,
    category: category.slug,
  });
  const url = absoluteUrl(resolved.locale, `/categories/${category.slug}`);

  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      <JsonLd
        data={breadcrumbSchema([
          { name: "Nexum Labs", url: absoluteUrl(resolved.locale, "/") },
          { name: tProducts("title"), url: absoluteUrl(resolved.locale, "/products") },
          { name, url },
        ])}
      />
      {/* The products of the first page, as the list a search engine reads the
          page as: a collection, each entry at its own product address. */}
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          "@id": `${url}#webpage`,
          url,
          name: t("metaTitle", { name }),
          inLanguage: resolved.locale,
          mainEntity: {
            "@type": "ItemList",
            numberOfItems: category.productCount,
            itemListElement: page.items.map((product, index) => ({
              "@type": "ListItem",
              position: index + 1,
              name: pickTranslation(product, resolved.locale)?.name ?? product.slug,
              url: absoluteUrl(resolved.locale, `/products/${product.slug}`),
            })),
          },
        }}
      />
      <nav aria-label={tProducts("title")} className="text-xs text-muted2">
        <Link href="/products" className="hover:text-accent">
          {tProducts("title")}
        </Link>
        <span aria-hidden="true"> / </span>
        <span>{name}</span>
      </nav>
      <h1 className="mt-2 text-3xl font-semibold text-ink">{t("heading", { name })}</h1>
      <p className="mt-2 max-w-2xl text-muted">
        {t.has(`guides.${category.slug}`)
          ? t(`guides.${category.slug}`)
          : t("intro", { name, count: category.productCount })}
      </p>
      <div className="mt-8">
        {/* `category` is a FIXED scope: "load more" stays inside it and no pill
            can leave it — moving between categories is the navigation below. */}
        <ProductCatalog
          initialProducts={page.items}
          initialCursor={page.nextCursor}
          initialHasMore={page.hasMore}
          sort="manual"
          category={category.slug}
          pageSize={CATEGORY_PAGE_SIZE}
          showFilters={false}
        />
      </div>
      <nav aria-label={t("others")} className="mt-16 border-t border-line pt-10 text-sm">
        <h2 className="text-sm font-medium uppercase tracking-widest text-muted2">{t("others")}</h2>
        <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
          {categories
            .filter((entry) => entry.slug !== category.slug)
            .map((entry) => (
              <li key={entry.slug}>
                <Link href={`/categories/${entry.slug}`} className="text-accent hover:underline">
                  {categoryName(entry, resolved.locale)}
                </Link>
              </li>
            ))}
          <li>
            <Link href="/products" className="text-accent hover:underline">
              {tProducts("heading")}
            </Link>
          </li>
        </ul>
      </nav>
    </div>
  );
}
