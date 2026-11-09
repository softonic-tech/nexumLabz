import type { Locale, PublicProduct, PublicProductVariant } from "@nexum/contracts";
import { CONTENT_SOURCE_LOCALE } from "@nexum/i18n";

import { slugify } from "./slugify";
import { purchasableVariants } from "./view";

export interface DosagePage {
  /** The URL segment, identical in every locale: `/products/retatrutide/10-mg`. */
  readonly slug: string;
  readonly variant: PublicProductVariant;
}

/** A variant's label ("10 mg") in the locale, then in the content source, then any. */
export function dosageLabel(variant: PublicProductVariant, locale: Locale): string | null {
  const names = variant.name;
  if (names === null) return null;
  return names[locale] ?? names[CONTENT_SOURCE_LOCALE] ?? Object.values(names).at(0) ?? null;
}

/**
 * One page per dosage, for products that offer more than one.
 *
 * A single-variant product gets none: its dosage page would repeat the product
 * page word for word. Neither does a product whose variants are not all
 * labelled: an unnamed variant has no dose to put in an address or a title.
 * Active variants count whatever their stock, so a dosage that sells out keeps
 * its URL. The segment comes from the content-source label, so it is the same
 * in every locale; a clash falls back to the SKU.
 */
export function dosagePages(product: PublicProduct): readonly DosagePage[] {
  const variants = purchasableVariants(product);
  const labels = variants.map((variant) => dosageLabel(variant, CONTENT_SOURCE_LOCALE));
  if (variants.length < 2 || labels.some((label) => label === null || slugify(label) === "")) return [];

  const taken = new Set<string>();
  return variants.flatMap((variant, index) => {
    const preferred = slugify(labels[index] ?? "");
    const slug = preferred !== "" && !taken.has(preferred) ? preferred : slugify(variant.sku);
    if (slug === "" || taken.has(slug)) return [];
    taken.add(slug);
    return [{ slug, variant }];
  });
}

export function findDosagePage(product: PublicProduct, slug: string): DosagePage | undefined {
  return dosagePages(product).find((page) => page.slug === slug);
}
