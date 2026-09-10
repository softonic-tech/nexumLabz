import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { PublicProduct } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { fetchAllProducts, fetchProductBySlug } from "@/lib/api";
import {
  mediaAlt,
  pickTranslation,
  primaryMedia,
  purchasableVariants,
} from "@/lib/catalog/view";
import { fetchAddOns } from "@/lib/catalog/add-ons";
import { AddOnStrip } from "@/components/add-on-strip";
import { ProductDescription } from "@/components/product-description";
import { ProductHeroImage } from "@/components/product-hero-image";
import { ProductPurchasePanel } from "@/components/product-purchase-panel";
import { ProductJsonLd } from "@/components/product-json-ld";
import { SelectedVariantProvider } from "@/components/selected-variant";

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
 *     The purchase panel below is a real variant PICKER — an earlier pass sold
 *     the first purchasable variant and left a multi-variant product reachable
 *     only through its default, which silently made the other sizes unbuyable.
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

  const translation = pickTranslation(product, activeLocale);
  const name = translation?.name ?? product.slug;
  const image = primaryMedia(product);

  return {
    title: name,
    ...(translation && translation.shortDescription.length > 0
      ? { description: translation.shortDescription }
      : {}),
    openGraph: {
      title: name,
      type: "website",
      ...(translation && translation.shortDescription.length > 0
        ? { description: translation.shortDescription }
        : {}),
      // Product imagery IS the OG image — nothing else synthesises one, and a
      // share card with no image is a share card nobody clicks.
      ...(image === undefined
        ? {}
        : {
            images: [
              {
                url: image.url,
                width: image.width,
                height: image.height,
                alt: mediaAlt(image, activeLocale, name),
              },
            ],
          }),
    },
  };
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "product" });
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;

  const product: PublicProduct | null = await fetchProductBySlug(slug, { locale: activeLocale });
  if (!product) notFound();

  const translation = pickTranslation(product, activeLocale);
  const name = translation?.name ?? product.slug;
  const variants = purchasableVariants(product);

  // AFTER the product, not alongside it, for two reasons: `notFound()` above
  // means a bad slug never spends this request at all, and excluding the page's
  // own product needs its id — the API resolves HISTORIC slugs, so the slug in
  // the URL is not reliably the one this product now answers to.
  //
  // It cannot throw: `fetchAddOns` degrades every failure to an empty list, so
  // an upsell can never take down the page that sells.
  const addOns = await fetchAddOns({ locale: activeLocale, excludeProductId: product.id });

  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      {/* OUTSIDE the provider, and a SERVER component: structured data injected
          after hydration is read inconsistently by crawlers. It describes the
          product, not the shopper's current selection, so it has no reason to
          cross the boundary. */}
      <ProductJsonLd product={product} locale={activeLocale} />
      {/* The chosen variant drives BOTH columns — the hero image on the left and
          the price, stock line and buy button on the right — so the selection
          is held once here rather than twice inside them. The page itself stays
          a server component: everything below is rendered from the single fetch
          above and passed down as plain props. */}
      <SelectedVariantProvider variants={variants}>
        <div className="grid gap-10 lg:grid-cols-2">
          <ProductHeroImage product={product} locale={activeLocale} name={name} />
          <div>
            <h1 className="text-3xl font-semibold text-ink">{name}</h1>
            {translation && translation.shortDescription.length > 0 && (
              <div className="mt-4 whitespace-pre-line text-muted">
                {translation.shortDescription}
              </div>
            )}
            {/* Client component: choosing a variant is state, and the price, the
                stock line and the add button all follow from that choice. */}
            <ProductPurchasePanel locale={activeLocale} />
            <p className="mt-8 border-t border-line pt-6 text-xs text-muted2">{t("usageNote")}</p>
          </div>
        </div>
      </SelectedVariantProvider>
      {translation && translation.description.length > 0 && (
        <div className="mt-16 max-w-3xl border-t border-line pt-10">
          <h2 className="text-sm font-medium uppercase tracking-widest text-muted2">
            {t("descriptionHeading")}
          </h2>
          {/* RENDERED AS HTML, and guarded twice. `description` is still a plain
              `z.string()` in the contract — a schema cannot tell safe markup
              from an `onerror` — so the guarantee is the sanitiser, not the
              type: the API sanitises on write and `<ProductDescription>`
              sanitises again here, on the server, before anything reaches
              `dangerouslySetInnerHTML`. Two passes because the write side is
              not the only way a row reaches this column (a bulk import, a
              migration, a console session), and because `sanitizeRichText` is
              idempotent, so the second pass costs one parse. A description that
              contains no markup at all still renders as plain text — see the
              component. */}
          <ProductDescription description={translation.description} />
        </div>
      )}
      {/* ADD-ONS: products flagged `listed: false`, which never appear on
          /products and are met HERE, beside the thing they accompany. Rendered
          from a fetch that cannot fail loudly, and absent entirely when there
          is nothing to offer. */}
      <div className="max-w-5xl">
        <AddOnStrip
          addOns={addOns}
          locale={activeLocale}
          heading={t("addOns.heading")}
          intro={t("addOns.intro")}
        />
      </div>
    </div>
  );
}
