import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { PublicProduct } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { fetchAllProducts, fetchProductBySlug } from "@/lib/api";
import { productMetadata } from "@/lib/catalog/product-metadata";
import { renderProductDetail } from "@/components/product-detail";

/**
 * The product detail page.
 *
 * Three properties of the catalog model drive everything on this page:
 *
 *  1. Copy is per-locale. `name` / `shortDescription` / `description` arrive as a
 *     `translations[]` array, so the page resolves the active locale here rather
 *     than trusting the server to have picked one.
 *  2. The SELLABLE UNIT IS THE VARIANT. A product carries one or more variants,
 *     each with its own SKU, price and stock, and the cart takes a `variantId`.
 *     The purchase panel is a real variant PICKER — an earlier pass sold
 *     the first purchasable variant and left a multi-variant product reachable
 *     only through its default, which silently made the other sizes unbuyable.
 *     Each dosage also has its own page (`[dosage]/page.tsx`).
 *  3. Prices are INTEGER minor units. They go through `@nexum/money` —
 *     never divided by 100 at a call site, which is how a JPY or a KWD price
 *     silently renders wrong.
 */
export const revalidate = 60;

/**
 * Pre-render every product, not the first page of them.
 *
 * `GET /v1/products` is cursor-paginated with a hard `limit` ceiling of 100, so
 * a single call would have silently stopped pre-rendering at product 101 and
 * left the rest to on-demand ISR — a slow first hit and, more importantly, a
 * catalog whose build output quietly depends on its size. `fetchAllProducts`
 * follows `nextCursor` to exhaustion.
 */
export async function generateStaticParams() {
  try {
    const items = await fetchAllProducts();
    return items.map((product) => ({ slug: product.slug }));
  } catch {
    // A build that cannot reach the API pre-renders nothing and falls back to
    // on-demand rendering, exactly as the Woo-backed version did.
    return [];
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const product = await fetchProductBySlug(slug, { locale: activeLocale });

  // A missing slug still renders a <title>, and a title is not a private
  // fallback: it is what the browser tab, the history entry and any share or
  // crawl of the URL show before `notFound()` resolves. A hardcoded "Product"
  // was therefore an untranslated English string served on /es — the one
  // hardcoded user-facing string left on this page.
  if (!product) {
    const t = await getTranslations({ locale: activeLocale, namespace: "products" });
    return { title: t("notFoundTitle") };
  }

  return productMetadata({ product, locale: activeLocale, path: `/products/${product.slug}` });
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;

  const product: PublicProduct | null = await fetchProductBySlug(slug, { locale: activeLocale });
  if (!product) notFound();

  return renderProductDetail({ product, locale: activeLocale });
}
