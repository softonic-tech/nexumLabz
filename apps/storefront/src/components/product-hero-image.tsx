"use client";

import Image from "next/image";
import type { Locale, PublicProduct } from "@nexum/contracts";
import { mediaAlt, variantMedia } from "@/lib/catalog/view";
import { useSelectedVariant } from "@/components/selected-variant";

/**
 * The detail page's lead image, following the SELECTED variant.
 *
 * A variant may carry one image of its own; when it does, picking that size must
 * show that size — a 10 mg vial next to a 20 mg price is a picture of the wrong
 * product. When it does not, the product gallery's primary image stands in, so a
 * catalog where only some variants have been photographed still renders.
 *
 * It is a client component only because the SELECTION is client state (see
 * `selected-variant.tsx`); everything it renders comes from props the server
 * already fetched, so there is no second request behind the swap.
 */
interface ProductHeroImageProps {
  readonly product: PublicProduct;
  /**
   * Active locale as a prop rather than `useLocale()`, matching `ProductCard`:
   * the resolution stays pure and the component renders identically in a test
   * with no intl provider around it.
   */
  readonly locale: Locale;
  /** The product's already-resolved display name — the alt-text fallback. */
  readonly name: string;
}

export function ProductHeroImage({ product, locale, name }: ProductHeroImageProps) {
  const { selected } = useSelectedVariant();
  const image = variantMedia(product, selected);

  return (
    // `fill` inside a fixed aspect-square frame, NOT the asset's own width and
    // height: the frame reserves the box before any image loads and keeps
    // reserving the same box across a swap, so two variant photos with different
    // intrinsic dimensions cannot resize the hero under the shopper's cursor.
    // Intrinsic sizing would reflow the column on every click.
    <div className="relative aspect-square overflow-hidden rounded-lg border border-line bg-surface">
      {image ? (
        <Image
          src={image.url}
          alt={mediaAlt(image, locale, name)}
          fill
          className="object-cover"
          sizes="(max-width: 1024px) 100vw, 50vw"
          priority
        />
      ) : (
        <div className="flex h-full items-center justify-center font-mono text-sm text-muted2">
          NEXUM LABS
        </div>
      )}
    </div>
  );
}
