import { getTranslations } from "next-intl/server";
import type { Locale, PublicProduct } from "@nexum/contracts";

import { fetchAllBlogPosts, fetchCertificates, fetchCurrentPromotion, fetchProducts } from "@/lib/api";
import { fetchAddOns } from "@/lib/catalog/add-ons";
import { findMoleculePage } from "@/lib/catalog/certificate-pages";
import { dosageLabel, dosagePages } from "@/lib/catalog/dosage";
import { fetchPackComponents } from "@/lib/catalog/pack-components";
import { articleMentionsProduct, literatureFor } from "@/lib/catalog/research";
import { LOCALIZED_PAGES } from "@/lib/localized-pages";
import { formatMoney } from "@nexum/money";
import { productQuestions } from "@/lib/catalog/product-questions";
import { productRating, productReviews } from "@/lib/catalog/ratings";
import { blogTranslation, categoryName, pickTranslation, purchasableVariants } from "@/lib/catalog/view";
import { asArray } from "@/lib/messages";
import { productCountries } from "@/lib/shipping/served-countries";
import { absoluteUrl } from "@/lib/site";
import { Link } from "@/i18n/navigation";
import { FaqAccordion, faqEntrySchema } from "@/components/faq-accordion";
import { JsonLd, breadcrumbSchema, faqPageSchema } from "@/components/json-ld";
import { PackContents } from "@/components/pack-contents";
import { PackPurchasePanel } from "@/components/pack-purchase-panel";
import { ProductDescription } from "@/components/product-description";
import { ProductGrid } from "@/components/product-grid";
import { ProductHeroImage } from "@/components/product-hero-image";
import { ProductJsonLd } from "@/components/product-json-ld";
import { ProductPurchasePanel } from "@/components/product-purchase-panel";
import { ProductRatings } from "@/components/product-ratings";
import { ProductSpecs } from "@/components/product-specs";
import { SelectedVariantProvider } from "@/components/selected-variant";
import { StarRating } from "@/components/star-rating";

/** How many related products to show below the description. */
const RELATED_PRODUCTS_COUNT = 4;

interface ProductDetailOptions {
  readonly product: PublicProduct;
  readonly locale: Locale;
  /** Set on a dosage page (`/products/<slug>/<dosage>`): that variant starts selected. */
  readonly dosageSlug?: string;
}

/**
 * The product detail body, shared by the product page and its dosage pages so
 * the two cannot drift apart. A plain async function rather than a component:
 * the pages return its result, so a test can render it like any other tree.
 */
export async function renderProductDetail({ product, locale, dosageSlug }: ProductDetailOptions) {
  const t = await getTranslations({ locale, namespace: "product" });
  const tNav = await getTranslations({ locale, namespace: "products" });
  const tBuy = await getTranslations({ locale, namespace: "buy" });
  // The countries this locale has a "<product> delivered to <country>" page for.
  const deliveredTo = productCountries(locale);

  const translation = pickTranslation(product, locale);
  const name = translation?.name ?? product.slug;
  const variants = purchasableVariants(product);
  const dosages = dosagePages(product);
  const currentDosage = dosages.find((page) => page.slug === dosageSlug);
  // Null until the product has real reviews — the stars and the block then
  // render nothing (see `@/lib/catalog/ratings`).
  const rating = productRating(product.slug);
  const category = product.categories.at(0);

  // AFTER the product, not alongside it, for two reasons: a bad slug never
  // spends this request at all, and excluding the page's own product needs its
  // id — the API resolves HISTORIC slugs, so the slug in the URL is not reliably
  // the one this product now answers to.
  //
  // It cannot throw: `fetchAddOns` degrades every failure to an empty list, so
  // an upsell can never take down the page that sells.
  const addOns = await fetchAddOns({ product });
  // The 2x1 notice under the price — catalogue products only: an add-on (the
  // water, syringes, wipes) is unlisted and gets no free unit. Never throws.
  const promotion = product.listed ? await fetchCurrentPromotion() : null;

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
          locale,
        })
          .then((page) => page.items.filter((item) => item.id !== product.id))
          .then((items) => items.slice(0, RELATED_PRODUCTS_COUNT))
          .catch(() => []);

  // The link to this product's own analysis pages. Same degradation rule: a
  // register that cannot be read hides the link, never the product.
  const analyses = await fetchCertificates()
    .then((certificates) => findMoleculePage(certificates, product.slug))
    .catch(() => undefined);

  // This product's own questions first, then the store's standing ones.
  const publications = literatureFor(product, packComponents.map((row) => row.product));
  const articles = await fetchAllBlogPosts({ locale })
    .then((posts) => posts.flatMap((post) => {
      const copy = blogTranslation(post, locale);
      return copy && articleMentionsProduct(copy.title, product, locale) ? [{ slug: post.slug, title: copy.title }] : [];
    }))
    .catch(() => []);
  const formatName = currentDosage && (dosageLabel(currentDosage.variant, locale) ?? currentDosage.slug);
  const productFaq = [
    ...productQuestions({ product, name, locale, analyses, t: (key, values) => t(`ownFaq.${key}`, values) }),
    ...asArray(faqEntrySchema, t.raw("faqItems")),
  ];

  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      {/* OUTSIDE the provider, and a SERVER component: structured data injected
          after hydration is read inconsistently by crawlers. It describes the
          product, not the shopper's current selection, so it has no reason to
          cross the boundary. */}
      <ProductJsonLd product={product} locale={locale} analyses={analyses} dosageSlug={dosageSlug} />
      {productFaq.length > 0 && <JsonLd data={faqPageSchema(productFaq)} />}
      {/* The same trail as the visible one above the title, plus the dosage on
          a dosage page: what a search result shows in place of the raw URL. */}
      <JsonLd
        data={breadcrumbSchema([
          { name: "Nexum Labs", url: absoluteUrl(locale, "/") },
          { name: tNav("title"), url: absoluteUrl(locale, "/products") },
          ...(category === undefined
            ? []
            : [
                {
                  name: categoryName(category, locale),
                  url: absoluteUrl(locale, `/categories/${category.slug}`),
                },
              ]),
          { name, url: absoluteUrl(locale, `/products/${product.slug}`) },
          ...(currentDosage === undefined
            ? []
            : [
                {
                  name: dosageLabel(currentDosage.variant, locale) ?? currentDosage.slug,
                  url: absoluteUrl(locale, `/products/${product.slug}/${currentDosage.slug}`),
                },
              ]),
        ])}
      />
      {/* The chosen variant drives BOTH columns — the hero image on the left and
          the price, stock line and buy button on the right — so the selection
          is held once here rather than twice inside them. The page itself stays
          a server component: everything below is rendered from the single fetch
          above and passed down as plain props. */}
      <SelectedVariantProvider variants={variants} initialVariantId={currentDosage?.variant.id}>
        <div className="grid gap-10 lg:grid-cols-2">
          <ProductHeroImage product={product} locale={locale} name={name} />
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
                    href={`/categories/${category.slug}`}
                    className="font-medium text-accent hover:underline"
                  >
                    {categoryName(category, locale)}
                  </Link>
                </>
              )}
              {currentDosage && (
                <>
                  <span aria-hidden="true"> / </span>
                  <Link href={`/products/${product.slug}`} className="text-accent hover:underline">{name}</Link>
                </>
              )}
            </nav>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">{formatName ? `${name} · ${formatName}` : name}</h1>
            {rating !== null && (
              <a href="#ratings" className="mt-2 inline-flex">
                <StarRating rating={rating} locale={locale} size="md" />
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
                  locale={locale}
                  product={product}
                  addOns={addOns}
                  components={packComponents}
                  promotion={promotion}
                />
                <PackContents
                  components={packComponents}
                  locale={locale}
                  heading={t("pack.heading")}
                />
              </>
            ) : (
              // Client component: choosing a variant is state, and the price,
              // the volume table, the add-ons and the add button all follow
              // from that choice — which is why they are ONE component and
              // ONE button.
              <ProductPurchasePanel locale={locale} product={product} addOns={addOns} promotion={promotion} />
            )}

            {/* THE SPEC BLOCK — PUREZA · FORMA · DESPACHO, the checklist, the
                lot line and the optional certificate link. ONE component for
                both branches above, so a pack page and a standard page cannot
                drift apart. Inside the provider on purpose: purity, lot and
                the COA link follow the SELECTED variant, not the first one
                that happens to carry a batch. */}
            <ProductSpecs product={product} locale={locale} />

            {/* Crawlable links to each dosage's own page, and to this
                compound's analyses: the picker above is client state, so
                without these a crawler sees neither. */}
            {dosages.length > 0 && (
              <nav aria-label={t("dosagesLabel")} className="mt-6 text-sm text-muted">
                <span className="text-muted2">{t("dosagesLabel")} </span>
                {dosages.map((page, index) => (
                  <span key={page.slug}>
                    {index > 0 && <span aria-hidden="true"> · </span>}
                    <Link
                      href={`/products/${product.slug}/${page.slug}`}
                      className="text-accent hover:underline"
                      {...(page.slug === dosageSlug ? { "aria-current": "page" as const } : {})}
                    >
                      {dosageLabel(page.variant, locale) ?? page.slug} · {formatMoney(page.variant.price.gross, page.variant.price.currency, locale)}
                    </Link>
                  </span>
                ))}
              </nav>
            )}
            {analyses !== undefined && (
              <p className="mt-3 text-sm">
                <Link href={`/coa/${product.slug}`} className="text-accent hover:underline">
                  {t("labAnalysesLink", { product: name, count: analyses.lots.length })}
                </Link>
              </p>
            )}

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
          <ProductDescription description={translation.description} locale={locale} />
        </div>
      )}
      <section className="mt-12 max-w-3xl border-t border-line pt-6">
        <h2 className="text-lg font-semibold">{t("documentation")}</h2>
        {publications.length > 0 && (
          <>
            <p className="mt-3 text-sm text-muted">{t("researchScope")}</p>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              {publications.map((study) => (
                <li key={study.pmid}>
                  <a href={`https://pubmed.ncbi.nlm.nih.gov/${study.pmid}/`} className="text-accent hover:underline">
                    {t(`studies.${study.pmid}`)} · {study.citation}
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
        <ul className="mt-4 space-y-2">
          {!currentDosage && analyses?.lots.map(({ lotSlug, certificate }) => (
            <li key={lotSlug}><Link href={`/coa/${product.slug}/${lotSlug}`} className="text-accent hover:underline">
              {t("reportFor", { sample: certificate.sample })}{certificate.lotCode && ` · ${certificate.lotCode}`}
            </Link></li>
          ))}
          {articles.map((post) => <li key={post.slug}><Link href={`/blog/${post.slug}`} className="text-accent hover:underline">{post.title}</Link></li>)}
          <li><Link href={LOCALIZED_PAGES.readCoa[locale]} className="text-accent hover:underline">{t("readReport")}</Link></li>
        </ul>
      </section>
      {rating !== null && (
        <ProductRatings rating={rating} reviews={productReviews(locale)} locale={locale} />
      )}
      {/* After the description, as the client asked (2026-11-03): the
          questions a shopper has at this point — box contents, lot, price per
          vial, shipping, stock, use. The same six on every product page. */}
      {deliveredTo.length > 0 && (
        <nav aria-label={tBuy("product.otherCountries", { name })} className="mt-10 text-sm text-muted">
          <span className="text-muted2">{tBuy("product.otherCountries", { name })} </span>
          {deliveredTo.map((country, index) => (
            <span key={country.slug}>
              {index > 0 && <span aria-hidden="true"> · </span>}
              <Link href={`/buy/${country.slug}/${product.slug}`} className="text-accent hover:underline">
                {tBuy(`in.${country.slug}`)}
              </Link>
            </span>
          ))}
        </nav>
      )}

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
