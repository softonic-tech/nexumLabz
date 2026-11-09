import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { fetchAllProducts, fetchProductBySlug } from "@/lib/api";
import { dosageLabel, dosagePages, findDosagePage } from "@/lib/catalog/dosage";
import { productMetadata } from "@/lib/catalog/product-metadata";
import { renderProductDetail } from "@/components/product-detail";

interface DosagePageProps {
  params: Promise<{ locale: string; slug: string; dosage: string }>;
}

/**
 * One page per dosage — `/products/retatrutide/10-mg` — for the searches that
 * name the dose. The page is the product page with that dosage selected; its
 * title, canonical and sitemap entry are its own. See `dosagePages` for which
 * products get them.
 */
export const revalidate = 60;

export async function generateStaticParams() {
  try {
    const products = await fetchAllProducts();
    return products.flatMap((product) =>
      dosagePages(product).map((page) => ({ slug: product.slug, dosage: page.slug })),
    );
  } catch {
    return [];
  }
}

async function resolve(params: DosagePageProps["params"]) {
  const { locale, slug, dosage } = await params;
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const product = await fetchProductBySlug(slug, { locale: activeLocale });
  const page = product === null ? undefined : findDosagePage(product, dosage);
  return { locale, activeLocale, product, page };
}

export async function generateMetadata({ params }: DosagePageProps): Promise<Metadata> {
  const { activeLocale, product, page } = await resolve(params);
  if (product === null || page === undefined) {
    const t = await getTranslations({ locale: activeLocale, namespace: "products" });
    return { title: t("notFoundTitle") };
  }
  return productMetadata({
    product,
    locale: activeLocale,
    path: `/products/${product.slug}/${page.slug}`,
    dosage: dosageLabel(page.variant, activeLocale) ?? page.slug,
  });
}

export default async function DosagePage({ params }: DosagePageProps) {
  const { locale, activeLocale, product, page } = await resolve(params);
  setRequestLocale(locale);
  if (product === null || page === undefined) notFound();

  return renderProductDetail({ product, locale: activeLocale, dosageSlug: page.slug });
}
