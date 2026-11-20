import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import type { Locale, PublicProduct } from "@nexum/contracts";

import { fitDescription, shareCard } from "@/lib/page-metadata";
import { absoluteUrl, localeAlternates } from "@/lib/site";

import { mediaAlt, pickTranslation, primaryMedia } from "./view";

interface ProductMetadataOptions {
  readonly product: PublicProduct;
  readonly locale: Locale;
  /** The page's own path, the same in every locale: `/products/x` or `/products/x/10-mg`. */
  readonly path: string;
  /** A dosage page's label ("10 mg"), appended to the name in the title. */
  readonly dosage?: string;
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
  dosage,
}: ProductMetadataOptions): Promise<Metadata> {
  const translation = pickTranslation(product, locale);
  const name = translation?.name ?? product.slug;
  const image = primaryMedia(product);

  const t = await getTranslations({ locale, namespace: "product" });
  const title = t("buyTitle", { name: dosage === undefined ? name : `${name} ${dosage}` });
  // The product's own summary when it has one, else the store's standard
  // line — never the layout's description, which is the same on every page. A
  // dosage page leads with its dose, so two doses do not share one description.
  const summary =
    translation && translation.shortDescription.length > 0
      ? translation.shortDescription
      : t("metaDescription", { name });
  const description = fitDescription(dosage === undefined ? summary : `${name} ${dosage}. ${summary}`);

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
