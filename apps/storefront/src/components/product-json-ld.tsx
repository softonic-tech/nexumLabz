import type { Locale, PublicProduct, PublicProductVariant } from "@nexum/contracts";
import { toDecimalString, type Minor } from "@nexum/money";
import { dosageLabel, dosagePages } from "@/lib/catalog/dosage";
import { pickTranslation, purchasableVariants } from "@/lib/catalog/view";
import { HANDLING_DAYS, SERVED_COUNTRIES, SHIPPING_RATES } from "@/lib/shipping/served-countries";
import type { MoleculePage } from "@/lib/catalog/certificate-pages";
import { absoluteUrl, siteOrigin } from "@/lib/site";

/**
 * schema.org `Product` + `AggregateOffer` for the detail page.
 *
 * WHY IT EXISTS. WordPress emitted structured data for every product; after the
 * cutover nothing did, so the catalog became invisible to rich results, Google
 * Merchant and every price comparison crawler at once. That is not a
 * nice-to-have for a store whose organic traffic was built on those listings.
 *
 * WHY IT IS SERVER-RENDERED AND NOT A `useEffect`. Structured data injected
 * after hydration is read inconsistently by crawlers and not at all by the ones
 * that do not execute JavaScript. This component has no `"use client"` and
 * returns a `<script type="application/ld+json">` in the initial HTML.
 *
 * WHY `toDecimalString` AND NOT `formatMoney`. `price` in schema.org is a
 * machine-readable decimal. `formatMoney(3450, "EUR", "es")` is "34,50 €" — a
 * currency symbol, and a decimal COMMA that a parser reads as a thousands
 * separator. Publishing that is a hundred-fold price error in a feed we do not
 * control the rendering of.
 *
 * THE JSON IS BUILT AS AN OBJECT AND SERIALISED BY `JSON.stringify`, so every
 * value in it is escaped. A template literal here would let a product
 * description containing `</script>` close the tag and inject markup — the
 * classic JSON-LD XSS, and the reason `<` is escaped below as well.
 */
interface ProductJsonLdProps {
  product: PublicProduct;
  locale: Locale;
  /** The product's published lot analyses, when it has any (`moleculePages`). */
  analyses?: MoleculePage | undefined;
  dosageSlug?: string | undefined;
}

export function ProductJsonLd({ product, locale, analyses, dosageSlug }: ProductJsonLdProps) {
  const translation = pickTranslation(product, locale);
  const name = translation?.name ?? product.slug;
  const url = absoluteUrl(locale, `/products/${product.slug}`);
  const variants = purchasableVariants(product);

  // No variant a customer could buy means nothing honest to publish. An offer
  // list a crawler cannot fulfil is worse than no structured data: it produces
  // rich results advertising a price that does not exist.
  if (variants.length === 0) return null;

  // `reduce`, not `Math.min(...)`: `Minor` is a BRANDED integer and `Math.min`
  // widens it to `number`, which would let a plain unbranded value flow into
  // `toDecimalString` from anywhere. The reduce preserves the brand.
  const prices: readonly Minor[] = variants.map((variant) => variant.price.gross);
  const lowPrice = prices.reduce((low, price) => (price < low ? price : low));
  const highPrice = prices.reduce((high, price) => (price > high ? price : high));
  const currency = variants[0]?.price.currency ?? "EUR";

  // Google's merchant listings ask where an offer ships, at what price and how
  // fast; without it they flag every product. The same figures as the shipping
  // page (`SHIPPING_RATES`). No return policy is published here: the store's
  // policy sets no fixed number of days to declare.
  const shippingDetails = SHIPPING_RATES.map((rate) => ({
    "@type": "OfferShippingDetails",
    shippingRate: {
      "@type": "MonetaryAmount",
      value: toDecimalString(rate.gross, "EUR"),
      currency: "EUR",
    },
    shippingDestination: SERVED_COUNTRIES.map((country) => ({
      "@type": "DefinedRegion",
      addressCountry: country.code,
    })),
    deliveryTime: {
      "@type": "ShippingDeliveryTime",
      handlingTime: {
        "@type": "QuantitativeValue",
        minValue: HANDLING_DAYS[0],
        maxValue: HANDLING_DAYS[1],
        unitCode: "DAY",
      },
      transitTime: {
        "@type": "QuantitativeValue",
        minValue: rate.transitDays[0],
        maxValue: rate.transitDays[1],
        unitCode: "DAY",
      },
    },
  }));

  const images = [...product.media].sort((a, b) => a.sortOrder - b.sortOrder).map((asset) => asset.url);
  const common = {
    "@context": "https://schema.org",
    name,
    url,
    ...(translation && translation.shortDescription.length > 0
      ? { description: translation.shortDescription }
      : {}),
    ...(images.length > 0 ? { image: images } : {}),
    ...(product.categories.length > 0
      ? { category: product.categories.map((category) => category.slug).join(" > ") }
      : {}),
    brand: { "@type": "Brand", name: "Nexum Labs" },
    // The lot certificates, each at its own page: the evidence behind the
    // purity the page states, as something a crawler can follow.
    ...(analyses === undefined || analyses.lots.length === 0
      ? {}
      : {
          subjectOf: analyses.lots.map(({ lotSlug, certificate }) => {
            const reportUrl = absoluteUrl(locale, `/coa/${analyses.productSlug}/${lotSlug}`);
            return {
              "@type": "Report",
              "@id": `${reportUrl}#report`,
              url: reportUrl,
              ...(certificate.lotCode === null ? {} : { identifier: certificate.lotCode }),
              ...(certificate.laboratory === null
                ? {}
                : { creator: { "@type": "Organization", name: certificate.laboratory } }),
            };
          }),
        }),
  };

  const offerFor = (variant: PublicProductVariant, offerUrl: string) => ({
    "@type": "Offer",
    sku: variant.sku,
    url: offerUrl,
    priceCurrency: variant.price.currency,
    price: toDecimalString(variant.price.gross, variant.price.currency),
    availability: availabilityOf(variant),
    itemCondition: "https://schema.org/NewCondition",
    // The same node `OrganizationJsonLd` declares on every page.
    seller: { "@id": `${siteOrigin()}#organization` },
    // VAT-inclusive is the EU display rule and the crawler has no way to
    // infer it; saying so prevents a comparison site adding tax twice.
    priceSpecification: {
      "@type": "PriceSpecification",
      priceCurrency: variant.price.currency,
      price: toDecimalString(variant.price.gross, variant.price.currency),
      valueAddedTaxIncluded: true,
    },
    shippingDetails,
  });

  // A product sold in several doses is a ProductGroup: each dose a variant
  // with its own `size`, page, price and stock — Google's variant markup, which
  // is how a merchant listing shows "10 mg" rather than one undifferentiated
  // price range. A product without dosage pages keeps the single offer list.
  const dosages = dosagePages(product);
  const payload =
    dosages.length === 0
      ? {
          ...common,
          "@type": "Product",
          offers: {
            "@type": "AggregateOffer",
            priceCurrency: currency,
            lowPrice: toDecimalString(lowPrice, currency),
            highPrice: toDecimalString(highPrice, currency),
            offerCount: variants.length,
            offers: variants.map((variant) => offerFor(variant, url)),
          },
        }
      : {
          ...common,
          "@type": "ProductGroup",
          "@id": `${url}#group`,
          productGroupID: product.slug,
          variesBy: ["https://schema.org/size"],
          hasVariant: dosages.map((page) => {
            const size = dosageLabel(page.variant, locale) ?? page.slug;
            const variantUrl = absoluteUrl(locale, `/products/${product.slug}/${page.slug}`);
            if (dosageSlug && dosageSlug !== page.slug) return { "@type": "Product", url: variantUrl };
            const image = page.variant.image?.url ?? images.at(0);
            return {
              "@type": "Product",
              name: `${name} ${size}`,
              sku: page.variant.sku,
              size,
              url: variantUrl,
              ...(image === undefined ? {} : { image }),
              offers: offerFor(page.variant, variantUrl),
            };
          }),
        };

  return (
    <script
      type="application/ld+json"
      // `dangerouslySetInnerHTML` is the only way to emit a JSON-LD block —
      // React would otherwise HTML-escape the JSON itself and no parser would
      // read it. What makes it safe is upstream: the payload is built as an
      // object and serialised by `JSON.stringify`, so every value is escaped,
      // and `<` is then escaped again so a description cannot close the tag.
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(payload).replace(/</g, "\\u003c"),
      }}
    />
  );
}

/** schema.org availability for one variant, honouring backorder. */
function availabilityOf(variant: PublicProductVariant): string {
  if (variant.inventory.available > 0) return "https://schema.org/InStock";
  return variant.inventory.allowBackorder
    ? "https://schema.org/BackOrder"
    : "https://schema.org/OutOfStock";
}
