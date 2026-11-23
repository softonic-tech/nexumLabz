import type { Metadata } from "next";
import { formatMoney } from "@nexum/money";
import { getTranslations } from "next-intl/server";
import type { Locale, PublicProduct, PublicProductVariant } from "@nexum/contracts";

import { fitDescription, shareCard } from "@/lib/page-metadata";
import { absoluteUrl, localeAlternates } from "@/lib/site";

import { dosageLabel } from "./dosage";
import { mediaAlt, pickTranslation, variantMedia } from "./view";

interface ProductMetadataOptions {
  readonly product: PublicProduct;
  readonly locale: Locale;
  /** The page's own path, the same in every locale: `/products/x` or `/products/x/10-mg`. */
  readonly path: string;
  /** Le format détermine le titre et la photo de partage de sa page. */
  readonly variant?: PublicProductVariant;
}

/**
 * Title, description, canonical, hreflang and share card for a product page or
 * one of its dosage pages.
 *
 * The title carries a purchase verb and, outside English, the locale's country
 * ("Comprar X en España", "Acheter X en France"): a shopper searching to buy
 * sees a result that promises exactly that. The layout appends "| Nexum Labs".
 */
export async function productMetadata({
  product,
  locale,
  path,
  variant,
}: ProductMetadataOptions): Promise<Metadata> {
  const translation = pickTranslation(product, locale);
  const name = translation?.name ?? product.slug;
  const image = variantMedia(product, variant);
  const dosage = variant && dosageLabel(variant, locale);

  const t = await getTranslations({ locale, namespace: "product" });
  const title = t("buyTitle", { name: !dosage ? name : `${name} ${dosage}` });
  // The product's own summary when it has one, else the store's standard
  // line — never the layout's description, which is the same on every page. A
  // dosage page leads with its dose, so two doses do not share one description.
  const summary =
    translation && translation.shortDescription.length > 0
      ? translation.shortDescription
      : t("metaDescription", { name });
  const description = fitDescription(variant && dosage
    ? t("formatDescription", { name, dosage, price: formatMoney(variant.price.gross, variant.price.currency, locale), summary })
    : summary);

  const canonical = absoluteUrl(locale, path);

  return {
    title,
    description,
    alternates: { canonical, languages: localeAlternates(path) },
    openGraph: {
      ...shareCard({ locale, url: canonical, title, description }),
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
                alt: mediaAlt(image, locale, name),
              },
            ],
          }),
    },
  };
}
