import type { Locale, PublicProduct, PublicProductVariant } from "@nexum/contracts";
import { toDecimalString, type Minor } from "@nexum/money";
import { mediaAlt, pickTranslation, purchasableVariants } from "@/lib/catalog/view";
import { HANDLING_DAYS, SERVED_COUNTRIES, SHIPPING_RATES } from "@/lib/shipping/served-countries";
import { absoluteUrl } from "@/lib/site";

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
}

export function ProductJsonLd({ product, locale }: ProductJsonLdProps) {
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

  const payload = {
    "@context": "https://schema.org",
    "@type": "Product",
    name,
    url,
    ...(translation && translation.shortDescription.length > 0
      ? { description: translation.shortDescription }
      : {}),
    ...(product.media.length > 0
      ? {
          image: [...product.media]
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((asset) => asset.url),
        }
      : {}),
    ...(product.media.length > 0
      ? { alternateName: mediaAlt(product.media.at(0), locale, name) }
      : {}),
    ...(product.categories.length > 0
      ? { category: product.categories.map((category) => category.slug).join(" > ") }
      : {}),
    brand: { "@type": "Brand", name: "Nexum Labs" },
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: currency,
      lowPrice: toDecimalString(lowPrice, currency),
      highPrice: toDecimalString(highPrice, currency),
      offerCount: variants.length,
      offers: variants.map((variant) => ({
        "@type": "Offer",
        sku: variant.sku,
        url,
        priceCurrency: variant.price.currency,
        price: toDecimalString(variant.price.gross, variant.price.currency),
        availability: availabilityOf(variant),
        // VAT-inclusive is the EU display rule and the crawler has no way to
        // infer it; saying so prevents a comparison site adding tax twice.
        priceSpecification: {
          "@type": "PriceSpecification",
          priceCurrency: variant.price.currency,
          price: toDecimalString(variant.price.gross, variant.price.currency),
          valueAddedTaxIncluded: true,
        },
        shippingDetails,
      })),
    },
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
