import { publicCertificateListSchema, type PublicCertificate } from "@nexum/contracts";

import { API_VERSION_PREFIX, apiRequest } from "./http";

/** Same window as the /coa page's ISR: staff see an edit within a minute. */
const CERTIFICATES_REVALIDATE_SECONDS = 60;

/**
 * Every published certificate of analysis, in the staff's order — the
 * "Análisis COA" page and the home section's teaser. Managed from the
 * dashboard's Certificados section (`GET /v1/certificates`).
 */
export async function fetchCertificates(): Promise<readonly PublicCertificate[]> {
  const { data } = await apiRequest({
    path: "/certificates",
    schema: publicCertificateListSchema,
    revalidate: CERTIFICATES_REVALIDATE_SECONDS,
  });
  return data.items;
}

/**
 * A certificate's document on the PUBLIC origin (rendered into HTML for a
 * browser, so never the internal API host) — inline for the preview and the
 * in-page viewer, or as an attachment for the download button. Null when the
 * public origin is not configured: the card then simply has no document.
 */
export function certificateFileHref(
  id: string,
  options: { readonly download?: boolean } = {},
): string | null {
  const publicUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!publicUrl) return null;
  const url = new URL(`/${API_VERSION_PREFIX}/certificates/${encodeURIComponent(id)}/file`, publicUrl);
  if (options.download === true) url.searchParams.set("download", "1");
  return url.toString();
}

/**
 * The card's preview image (a WebP of a PDF's first page, rendered once by
 * the API, or the image document itself) on the PUBLIC origin. A plain image,
 * so the page shows previews immediately instead of loading PDF.js per card.
 */
export function certificatePreviewHref(id: string): string | null {
  const publicUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!publicUrl) return null;
  return new URL(`/${API_VERSION_PREFIX}/certificates/${encodeURIComponent(id)}/preview`, publicUrl).toString();
}
