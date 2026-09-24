import { API_VERSION_PREFIX } from "./http";

/**
 * The STABLE link to a product's certificate of analysis:
 * `GET /v1/products/:slug/coa` on the API, which signs a fresh private-bucket
 * URL at click time and 302s to it — or 404s when the certificate is missing
 * or the admin has not switched it on.
 *
 * ONE CERTIFICATE PER PRODUCT, so no variant parameter: the client chose a
 * product-level document with a visibility switch over per-lot certificates.
 *
 * WHY THE PAGE NEVER EMBEDS A SIGNED URL. The product page is ISR-cached, and
 * a signed URL expires — an hour after the page was rendered, the link in it
 * was dead. This URL never changes, so the cache cannot go stale around it.
 *
 * ALWAYS THE PUBLIC ORIGIN, never `apiOrigin()`: this string is rendered into
 * HTML for a browser to follow, and on the server `apiOrigin()` resolves to
 * `API_INTERNAL_URL` — a container hostname no browser can reach.
 *
 * Returns null rather than throwing when the public origin is not configured:
 * the link is optional by design, and a missing variable must cost the page a
 * button, not a 500.
 */
export function productCoaHref(slug: string): string | null {
  const publicUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!publicUrl) return null;
  return new URL(
    `/${API_VERSION_PREFIX}/products/${encodeURIComponent(slug)}/coa`,
    publicUrl,
  ).toString();
}
