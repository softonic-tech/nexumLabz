import type { PublicCertificate } from "@nexum/contracts";

import { slugify } from "./slugify";

export interface LotPage {
  /** `/coa/<product slug>/<lot slug>`. */
  readonly lotSlug: string;
  readonly certificate: PublicCertificate;
}

export interface MoleculePage {
  /** `/coa/<product slug>` — the product's own slug, so it matches its shop page. */
  readonly productSlug: string;
  readonly lots: readonly LotPage[];
}

/**
 * The analysis pages: one per product that has published certificates, and one
 * per certificate under it. A certificate linked to no product stays on the
 * register only — there is no molecule to file it under.
 *
 * The lot segment is the lot code ("RET15-001" → "ret15-001"); a certificate
 * without one, or whose code clashes with a sibling's, uses its id instead, so
 * every lot page has a distinct, stable address.
 */
export function moleculePages(certificates: readonly PublicCertificate[]): readonly MoleculePage[] {
  const byProduct = new Map<string, PublicCertificate[]>();
  for (const certificate of certificates) {
    if (certificate.product === null) continue;
    const list = byProduct.get(certificate.product.slug) ?? [];
    list.push(certificate);
    byProduct.set(certificate.product.slug, list);
  }

  return [...byProduct].map(([productSlug, list]) => {
    const taken = new Set<string>();
    const lots = list.map((certificate) => {
      const fromCode = certificate.lotCode === null ? "" : slugify(certificate.lotCode);
      const lotSlug = fromCode !== "" && !taken.has(fromCode) ? fromCode : certificate.id;
      taken.add(lotSlug);
      return { lotSlug, certificate };
    });
    return { productSlug, lots };
  });
}

export function findMoleculePage(
  certificates: readonly PublicCertificate[],
  productSlug: string,
): MoleculePage | undefined {
  return moleculePages(certificates).find((page) => page.productSlug === productSlug);
}
