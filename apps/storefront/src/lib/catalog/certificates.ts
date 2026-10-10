import type { Locale, PublicProduct } from "@nexum/contracts";

import { productName } from "./view";

/**
 * One certificate of analysis as the certificates page and the home section
 * render it. Built from the PUBLIC product: the API sends `certificate`
 * details only while `hasCoa` is true, and the document itself is reached
 * through the product's stable COA routes by `slug`.
 */
export interface CertificateView {
  readonly slug: string;
  readonly productName: string;
  /** As printed on the certificate, falling back to the product name. */
  readonly sample: string;
  readonly lotCode: string | null;
  readonly purityPercent: number | null;
  readonly laboratory: string | null;
  readonly verificationKey: string | null;
}

/** The product's certificate, or null when the shop does not offer one. */
export function certificateView(product: PublicProduct, locale: Locale): CertificateView | null {
  if (!product.hasCoa) return null;
  const name = productName(product, locale);
  const details = product.certificate;
  return {
    slug: product.slug,
    productName: name,
    sample: details?.sample ?? name,
    lotCode: details?.lotCode ?? null,
    purityPercent: details?.purityPercent ?? null,
    laboratory: details?.laboratory ?? null,
    verificationKey: details?.verificationKey ?? null,
  };
}

/** Every offered certificate among `products`, in the catalogue's order. */
export function certificateViews(
  products: readonly PublicProduct[],
  locale: Locale,
): CertificateView[] {
  return products.flatMap((product) => {
    const view = certificateView(product, locale);
    return view === null ? [] : [view];
  });
}
