import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { PublicProduct } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { fetchAllProducts, fetchProductBySlug, fetchProducts } from "@/lib/api";
import {
  categoryName,
  mediaAlt,
  pickTranslation,
  primaryMedia,
  purchasableVariants,
} from "@/lib/catalog/view";
import { fetchAddOns } from "@/lib/catalog/add-ons";
import { fetchPackComponents } from "@/lib/catalog/pack-components";
import { Link } from "@/i18n/navigation";
import { PackContents } from "@/components/pack-contents";
import { PackPurchasePanel } from "@/components/pack-purchase-panel";
import { ProductDescription } from "@/components/product-description";
import { ProductGrid } from "@/components/product-grid";
import { ProductHeroImage } from "@/components/product-hero-image";
import { ProductPurchasePanel } from "@/components/product-purchase-panel";
import { ProductJsonLd } from "@/components/product-json-ld";
import { ProductSpecs } from "@/components/product-specs";
import { FaqAccordion, faqEntrySchema } from "@/components/faq-accordion";
import { ProductRatings } from "@/components/product-ratings";
import { StarRating } from "@/components/star-rating";
import { productRating, productReviews } from "@/lib/catalog/ratings";
import { asArray } from "@/lib/messages";
import { localeAlternates } from "@/lib/site";
import { SelectedVariantProvider } from "@/components/selected-variant";

/** How many related products to show below the description. */
const RELATED_PRODUCTS_COUNT = 4;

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

  /* Verbe transactionnel par langue : « Buy X — Nexum Labs », « Acheter X »,
     « Comprar X », « Koop X ». Capte l’intent transactionnelle sur la SERP :
     une recherche d’achat voit un title qui le promet. */
  const tp = await getTranslations({ locale: activeLocale, namespace: "product" });
  const title = tp("buyTitle", { name });

  const alternates = localeAlternates(`/products/${product.slug}`);
  const canonical = alternates[activeLocale];

  return {
    title,
    ...(translation && translation.shortDescription.length > 0
      ? { description: translation.shortDescription }
      : {}),
    alternates: {
      ...(canonical === undefined ? {} : { canonical }),
      languages: alternates,
    },
    openGraph: {
      title,
      type: "website",
      ...(canonical === undefined ? {} : { url: canonical }),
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
  const tNav = await getTranslations({ locale, namespace: "products" });
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;

  const product: PublicProduct | null = await fetchProductBySlug(slug, { locale: activeLocale });
  if (!product) notFound();

  const translation = pickTranslation(product, activeLocale);
  const name = translation?.name ?? product.slug;
  const variants = purchasableVariants(product);
  const productFaq = asArray(faqEntrySchema, t.raw("faqItems"));
  // Null until the product has real reviews — the stars and the block then
  // render nothing (see `@/lib/catalog/ratings`).
  const rating = productRating(product.slug);
  const category = product.categories.at(0);

  // AFTER the product, not alongside it, for two reasons: `notFound()` above
  // means a bad slug never spends this request at all, and excluding the page's
  // own product needs its id — the API resolves HISTORIC slugs, so the slug in
  // the URL is not reliably the one this product now answers to.
  //
  // It cannot throw: `fetchAddOns` degrades every failure to an empty list, so
  // an upsell can never take down the page that sells.
  const addOns = await fetchAddOns({ product });

  // A PACK's own components, resolved for the read-only "this pack includes…"
  // panel below. `fetchPackComponents` costs nothing for every non-PACK
  // product — `packComponents` is empty for all of them, so no request runs.
  const packComponents = await fetchPackComponents(product);

  // RELATED = "same category", the only signal the catalog actually carries —
  // there is no curated or purchase-history-based relation to read instead.
  // A product with no category, or an API hiccup, simply shows no section
  // rather than a broken one; `fetchAddOns` above sets the precedent for
  // degrading an upsell to nothing instead of failing the page that sells.
  const related =
    category === undefined
      ? []
      : await fetchProducts({
          category: category.slug,
          limit: RELATED_PRODUCTS_COUNT + 1,
          locale: activeLocale,
        })
          .then((page) => page.items.filter((item) => item.id !== product.id))
          .then((items) => items.slice(0, RELATED_PRODUCTS_COUNT))
          .catch(() => []);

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
            {/* THE EYEBROW IS NAVIGATION, NOT DECORATION. A research compound
                arrives from a category page or a search, and "where am I in the
                catalogue?" is the first orientation question. Rendered only when
                the product actually carries a category rather than inventing a
                crumb for one that does not. */}
            <nav aria-label={tNav("title")} className="text-xs text-muted2">
              <Link href="/products" className="hover:text-accent">
                {tNav("title")}
              </Link>
              {category !== undefined && (
                <>
                  <span aria-hidden="true"> / </span>
                  <Link
                    href={`/products?category=${category.slug}`}
                    className="font-medium text-accent hover:underline"
                  >
                    {categoryName(category, activeLocale)}
                  </Link>
                </>
              )}
            </nav>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">{name}</h1>
            {rating !== null && (
              <a href="#ratings" className="mt-2 inline-flex">
                <StarRating rating={rating} locale={activeLocale} size="md" />
              </a>
            )}
            {translation && translation.shortDescription.length > 0 && (
              <div className="mt-3 whitespace-pre-line text-muted">
                {translation.shortDescription}
              </div>
            )}
            {/* A PACK skips variant selection and volume tiers entirely —
                there is nothing to choose between, only a flat price and a
                fixed set of components — so it renders its own, smaller
                purchase column plus a read-only list of what it contains,
                rather than the normal picker/tiers column below. ADD-ONS
                travel to BOTH branches, unconditionally: a pack is an
                ordinary product with its own `addOns` edges, independent of
                `packComponents` end to end. */}
            {product.kind === "PACK" ? (
              <>
                <PackPurchasePanel
                  locale={activeLocale}
                  product={product}
                  addOns={addOns}
                  components={packComponents}
                />
                <PackContents
                  components={packComponents}
                  locale={activeLocale}
                  heading={t("pack.heading")}
                />
              </>
            ) : (
              // Client component: choosing a variant is state, and the price,
              // the volume table, the add-ons and the add button all follow
              // from that choice — which is why they are ONE component and
              // ONE button.
              <ProductPurchasePanel
                locale={activeLocale}
                product={product}
                addOns={addOns}
              />
            )}

            {/* THE SPEC BLOCK — PUREZA · FORMA · DESPACHO, the checklist, the
                lot line and the optional certificate link. ONE component for
                both branches above, so a pack page and a standard page cannot
                drift apart. Inside the provider on purpose: purity, lot and
                the COA link follow the SELECTED variant, not the first one
                that happens to carry a batch. */}
            <ProductSpecs product={product} locale={activeLocale} />

            <p className="mt-6 text-xs text-muted2">{t("usageNote")}</p>
          </div>
        </div>
      </SelectedVariantProvider>
      {translation && translation.description.length > 0 && (
        <div className="mt-16 border-t border-line pt-10">
          <h2 className="text-sm font-medium uppercase tracking-widest text-muted2">
            {t("descriptionHeading")}
          </h2>
          {/* Plain text, or FULL HTML rendered in a sandboxed frame that is
              isolated from the shop — see <ProductDescription>. The section is
              full width so a custom layout or background can use the page. */}
          <ProductDescription description={translation.description} locale={activeLocale} />
        </div>
      )}
      {rating !== null && (
        <ProductRatings rating={rating} reviews={productReviews(activeLocale)} locale={activeLocale} />
      )}
      {/* After the description, as the client asked (2026-11-03): the
          questions a shopper has at this point — box contents, lot, price per
          vial, shipping, stock, use. The same six on every product page. */}
      {productFaq.length > 0 && (
        <div className="mt-16 border-t border-line pt-10" data-testid="product-faq">
          <h2 className="text-sm font-medium uppercase tracking-widest text-muted2">{t("faqHeading")}</h2>
          <div className="mt-6 max-w-3xl">
            <FaqAccordion entries={productFaq} />
          </div>
        </div>
      )}
      {related.length > 0 && (
        <div className="mt-16 border-t border-line pt-10">
          <h2 className="text-sm font-medium uppercase tracking-widest text-muted2">
            {t("relatedHeading")}
          </h2>
          <div className="mt-6">
            {/* `showFilters={false}`: four related items are a curated set, not
                a paginated catalog a shopper would expect to narrow further —
                see `ProductGrid`'s own doc comment on when the pills apply. */}
            <ProductGrid products={related} showFilters={false} />
          </div>
        </div>
      )}
    </div>
  );
}
