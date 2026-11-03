import Image from "next/image";
import type { Locale, PublicPackComponent } from "@nexum/contracts";
import { formatMoney } from "@nexum/money";

import { Link } from "@/i18n/navigation";
import { mediaAlt, productName, variantLabel, variantMedia } from "@/lib/catalog/view";

/**
 * "This pack includes…" — READ-ONLY, unlike `ProductAddOnsField` it visually
 * echoes. An add-on is a choice a shopper makes; a pack's contents are not: the
 * admin pinned exactly one variant per component (spec: "admin pins one variant
 * per component, shopper does not choose"), so there is no checkbox or radio
 * here to tick, only a list of what is already decided.
 *
 * PRICED FROM THE PINNED VARIANT, NEVER A "PRIMARY" ONE. `PublicPackComponent`
 * carries which of `product.variants` was actually pinned — resolving it by id
 * here, rather than falling back to `productPrice()`'s own cheapest-first
 * default, is the fix for a real bug: this panel used to always show the
 * lowest-dose variant's price regardless of what the admin configured.
 *
 * A SERVER COMPONENT. Nothing here is a choice or an effect — the components
 * were already resolved (`fetchPackComponents`) before this renders, so there
 * is no reason to ship it to the client.
 *
 * EACH ROW LINKS TO ITS OWN PDP, the same way the "related products" grid
 * does — a shopper who wants to know more about one ingredient of the pack can
 * always get there, and it costs nothing extra: the full product is already in
 * hand from `fetchPackComponents`.
 */
interface PackContentsProps {
  readonly components: readonly PublicPackComponent[];
  readonly locale: Locale;
  readonly heading: string;
}

export function PackContents({ components, locale, heading }: PackContentsProps) {
  if (components.length === 0) return null;

  return (
    <div className="mt-6 border-t border-line pt-5">
      <p className="text-xs font-medium uppercase tracking-widest text-muted2">{heading}</p>
      <ul className="mt-3 grid gap-2">
        {components.map((component) => {
          const { product } = component;
          // The pinned variant may be missing from `product.variants` — the
          // API only returns ACTIVE variants here, and the one the admin
          // pinned could have been deactivated since. The row still renders
          // (a shopper must see every real component, not a silently
          // shortened list) — price and dose are simply omitted rather than
          // guessed from some OTHER variant.
          const variant = product.variants.find((row) => row.id === component.variantId);
          const image = variantMedia(product, variant);
          const name = productName(product, locale);
          const dose = variant === undefined ? null : variantLabel(variant, locale);
          const price =
            variant === undefined
              ? null
              : formatMoney(variant.price.gross, variant.price.currency, locale);

          return (
            <li
              key={`${product.id}:${component.variantId}`}
              className="rounded-[12px] border border-line bg-paper p-3"
            >
              <Link href={`/products/${product.slug}`} className="flex items-center gap-3">
                <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded border border-line bg-surface">
                  {image && (
                    <Image
                      src={image.url}
                      alt={mediaAlt(image, locale, name)}
                      fill
                      className="object-cover"
                      sizes="48px"
                    />
                  )}
                </div>
                <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="text-sm text-ink hover:text-accent">
                    {name}
                    {dose !== null && <span className="text-muted2"> · {dose}</span>}
                    {component.quantity > 1 && (
                      <span className="text-muted2"> · ×{component.quantity}</span>
                    )}
                  </span>
                  {price !== null && (
                    <span className="font-figure text-sm text-muted">{price}</span>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
