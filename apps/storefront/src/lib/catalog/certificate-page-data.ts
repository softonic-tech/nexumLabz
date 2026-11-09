import type { Locale } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";

import { fetchCertificates } from "@/lib/api";

import { certificateView } from "./certificates";
import { findMoleculePage, moleculePages, type MoleculePage } from "./certificate-pages";

/** Every `{ product, lot }` pair, or none when the build cannot reach the API. */
export async function certificatePageParams(): Promise<
  readonly { readonly product: string; readonly lot?: string }[]
> {
  try {
    return moleculePages(await fetchCertificates()).flatMap((page) => [
      { product: page.productSlug },
      ...page.lots.map((lot) => ({ product: page.productSlug, lot: lot.lotSlug })),
    ]);
  } catch {
    return [];
  }
}

export interface ResolvedMoleculePage {
  readonly locale: Locale;
  readonly page: MoleculePage;
  /** The product's name in the locale, from the certificate's own product link. */
  readonly productName: string;
}

/** The molecule page for a URL segment, or undefined (a 404). */
export async function resolveMoleculePage(
  rawLocale: string,
  productSlug: string,
): Promise<ResolvedMoleculePage | undefined> {
  const locale = isStorefrontLocale(rawLocale) ? rawLocale : DEFAULT_STOREFRONT_LOCALE;
  const page = findMoleculePage(await fetchCertificates(), productSlug);
  const first = page?.lots.at(0);
  if (page === undefined || first === undefined) return undefined;
  const productName = certificateView(first.certificate, locale).productName ?? productSlug;
  return { locale, page, productName };
}
