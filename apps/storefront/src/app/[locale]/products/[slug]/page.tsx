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
  const tNav = await getTranslations({ locale, namespace: "products" });
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;

  const product: PublicProduct | null = await fetchProductBySlug(slug, { locale: activeLocale });
  if (!product) notFound();

  const translation = pickTranslation(product, activeLocale);
  const name = translation?.name ?? product.slug;
  const variants = purchasableVariants(product);
  const category = product.categories.at(0);
  // The first batch the product carries. Variants are batched individually, so
  // this is "this product is batch-tested, here is its record", not a claim
  // about the specific vial that ships — which is what the certificate on the
  // order is for.
  const batch = product.variants.find((variant) => variant.batch !== null)?.batch ?? null;
  const purity = batch?.purityPercent ?? null;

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
                <PackPurchasePanel locale={activeLocale} product={product} addOns={addOns} />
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

            {/* THE REASSURANCE ROW, and every claim on it is substantiated by
                data on this page. Purity is the batch's own figure, so a product
                with no batch shows no purity rather than a rounded boast; the
                batch-testing claim is the one the catalogue already makes in
                `products.intro`. Nothing here is a marketing line invented to
                fill the row. */}
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 border-t border-line pt-6 text-xs text-muted">
              {purity !== null && (
                <li className="font-mono">{t("trust.purity", { value: purity })}</li>
              )}
              <li>{t("trust.batchTested")}</li>
            </ul>

            {/* THE BATCH RECORD, laid out as label/value pairs rather than the
                three-column table a competitor's reference shows — this product
                only carries THREE real fields (purity, test method, lot code),
                and a table with empty cells for a fourth ("form") that no part
                of the catalog data model tracks would be inventing a claim
                rather than stating one. */}
            {batch !== null && (
              <dl className="mt-4 grid grid-cols-3 gap-x-4 gap-y-1 border-t border-line pt-4 text-xs">
                <dt className="text-muted2">{t("spec.purity")}</dt>
                <dd className="col-span-2 font-mono text-ink">
                  {t("trust.purity", { value: batch.purityPercent })}
                </dd>
                <dt className="text-muted2">{t("spec.method")}</dt>
                <dd className="col-span-2 font-mono text-ink">{batch.testMethod}</dd>
                <dt className="text-muted2">{t("spec.lot")}</dt>
                <dd className="col-span-2 font-mono text-ink">{batch.lotCode}</dd>
              </dl>
            )}

            <p className="mt-4 text-xs text-muted">{t("shipping.nextBusinessDay")}</p>

            {/* Lit up automatically once a batch actually carries a signed COA
                URL — nothing here needs to change when that ships; the
                contract already models `coaUrl` as nullable per batch, which
                is exactly "optional, admin's choice, per product". */}
            {batch !== null && batch.coaUrl !== null && (
              <a
                href={batch.coaUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
              >
                {t("spec.coaLink")}
              </a>
            )}

            <p className="mt-6 text-xs text-muted2">{t("usageNote")}</p>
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
