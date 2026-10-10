import type { Locale } from "@nexum/contracts";

import { listProducts } from "./api";
import type { AdminHttp } from "./http";

/**
 * The products a certificate may be linked to, resolved to display names —
 * for the certificate form's picker and the list's "Producto" column.
 *
 * RETURNS `undefined` ON FAILURE rather than throwing or returning `[]`: the
 * form then HIDES the picker and leaves `productId` out of its payload, so a
 * product-list blip can neither block saving a certificate nor silently unlink
 * the product it already has. `[]` would mean "there are no products".
 *
 * One page of 100, sorted by name — the same ceiling `loadPackComponentCandidates`
 * uses. Packs are included: a pack can have its own certificate.
 */
export interface CertificateProductOption {
  readonly id: string;
  readonly name: string;
}

export async function loadCertificateProductOptions(
  http: AdminHttp,
  locale: Locale,
): Promise<readonly CertificateProductOption[] | undefined> {
  try {
    // `listProducts` sorts by an es/en name only; French resolves its own label below.
    const sortLocale = locale === "en" ? "en" : "es";
    const page = await listProducts(http, { limit: 100, sort: "name", locale: sortLocale });
    return page.items.map((product) => ({
      id: product.id,
      // Active locale → first translation → slug, matching the admin product
      // list's own `displayName`; a blank option label is unusable.
      name:
        product.translations.find((translation) => translation.locale === locale)?.name ??
        product.translations[0]?.name ??
        product.slug,
    }));
  } catch {
    return undefined;
  }
}
