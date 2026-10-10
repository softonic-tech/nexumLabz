import type { CertificateFileType, Locale, PublicCertificate } from "@nexum/contracts";

import { pickTranslation } from "./view";

/**
 * One certificate of analysis as the "Análisis COA" page and the home teaser
 * render it, resolved for the active locale. Staff manage these from the
 * dashboard's Certificados section; the API lists only published ones that
 * have a document.
 */
export interface CertificateView {
  readonly id: string;
  readonly sample: string;
  /** The linked product's name ("Producto en cuestión"), or null when unlinked. */
  readonly productName: string | null;
  readonly lotCode: string | null;
  readonly purityPercent: number | null;
  readonly laboratory: string | null;
  readonly verificationKey: string | null;
  readonly verificationUrl: string | null;
  /** The host of `verificationUrl` without "www." — "Consulta en janoshik.com". */
  readonly verificationSite: string | null;
  readonly fileType: CertificateFileType;
}

export function certificateView(certificate: PublicCertificate, locale: Locale): CertificateView {
  return {
    id: certificate.id,
    sample: certificate.sample,
    productName:
      certificate.product === null
        ? null
        : (pickTranslation(certificate.product, locale)?.name ?? certificate.product.slug),
    lotCode: certificate.lotCode,
    purityPercent: certificate.purityPercent,
    laboratory: certificate.laboratory,
    verificationKey: certificate.verificationKey,
    verificationUrl: certificate.verificationUrl,
    verificationSite: siteOf(certificate.verificationUrl),
    fileType: certificate.fileType,
  };
}

function siteOf(url: string | null): string | null {
  if (url === null) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
