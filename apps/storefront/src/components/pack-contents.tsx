import Image from "next/image";
import type { Locale, PublicProduct } from "@nexum/contracts";

import { Link } from "@/i18n/navigation";
import { mediaAlt, primaryMedia, productName, productPrice } from "@/lib/catalog/view";

/**
 * "This pack includes…" — READ-ONLY, unlike `ProductAddOnsField` it visually
 * echoes. An add-on is a choice a shopper makes; a pack's contents are not: the
 * admin pinned exactly one variant per component (spec: "admin pins one variant
 * per component, shopper does not choose"), so there is no checkbox or radio
 * here to tick, only a list of what is already decided.
 *
 * A SERVER COMPONENT. Nothing here is a choice or an effect — the components
 * were already resolved (`fetchPackComponents`) before this renders, so there
 * is no reason to ship it to the client.
 *
 * EACH ROW LINKS TO ITS OWN PDP, the same way the "related products" grid
 * does — a shopper who wants to know more about one ingredient of the pack can
 * always get there, and it costs nothing extra: the full `PublicProduct` is
 * already in hand from `fetchPackComponents`.
 */
interface PackContentsProps {
  readonly components: readonly PublicProduct[];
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
          const image = primaryMedia(component);
          const name = productName(component, locale);
          const price = productPrice(component, locale);

          return (
            <li
              key={component.id}
              className="rounded-[12px] border border-line bg-paper p-3"
            >
              <Link href={`/products/${component.slug}`} className="flex items-center gap-3">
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
                  <span className="text-sm text-ink hover:text-accent">{name}</span>
                  {price !== null && (
                    <span className="font-mono text-sm text-muted">{price}</span>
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
