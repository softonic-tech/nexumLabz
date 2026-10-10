import { API_VERSION_PREFIX, ApiError, apiUrl, readErrorEnvelope } from "./http";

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

/**
 * The certificates page's "download" button: the same bytes as the in-page
 * viewer reads (`GET /v1/products/:slug/coa/file`), served as an ATTACHMENT
 * via `?download=1`. A cross-origin `<a download>` is ignored by browsers, so
 * the API's Content-Disposition is what makes this save rather than open.
 * Public origin and null-when-unset for the reasons `productCoaHref` gives.
 */
export function productCoaDownloadHref(slug: string): string | null {
  const publicUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!publicUrl) return null;
  const url = new URL(
    `/${API_VERSION_PREFIX}/products/${encodeURIComponent(slug)}/coa/file`,
    publicUrl,
  );
  url.searchParams.set("download", "1");
  return url.toString();
}

/**
 * The certificate's BYTES, for the in-page viewer — `GET
 * /v1/products/:slug/coa/file`, fetched by the BROWSER straight from the API
 * (the storefront calls the API directly; see `CLAUDE.md`), which serves it
 * inline with `Cache-Control: private, max-age=300`.
 *
 * Why not the 302 above: `fetch` would follow it to a presigned URL on the
 * private bucket — a third origin whose CORS policy is not ours — and the read
 * would fail as an opaque network error. The API already answers this origin.
 *
 * `credentials: "omit"`: the file is public (visibility is the admin's switch,
 * not the customer's session), so no cookie has any business on the request,
 * and a credential-less simple GET needs no preflight.
 *
 * VALIDATED AT THE BOUNDARY, as far as a binary body can be: a non-2xx is a
 * typed `ApiError` carrying the platform envelope, and a 2xx that is not
 * `application/pdf` (a proxy's HTML error page, a misrouted request) is refused
 * here rather than handed to the PDF parser to fail on obscurely.
 */
export async function fetchProductCoaPdf(
  slug: string,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const res = await fetch(apiUrl(`/products/${encodeURIComponent(slug)}/coa/file`), {
    method: "GET",
    credentials: "omit",
    headers: { Accept: "application/pdf" },
    ...(signal === undefined ? {} : { signal }),
  });

  if (!res.ok) {
    throw new ApiError(res.status, await readErrorEnvelope(res));
  }

  const contentType = res.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/pdf")) {
    throw new ApiError(res.status, null);
  }

  return new Uint8Array(await res.arrayBuffer());
}
