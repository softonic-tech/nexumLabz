"use client";

import Image from "next/image";
import type { Locale, PublicProduct } from "@nexum/contracts";
import { mediaAlt, variantMedia } from "@/lib/catalog/view";
import { useSelectedVariant } from "@/components/selected-variant";

/**
 * The detail page's lead image: the product's own until a variant is CHOSEN,
 * then that variant's own photo (falling back to the product's when it has
 * none).
 *
 * IT USED TO ALWAYS FOLLOW THE SELECTION, then that was reversed, and now it
 * follows again — but gated on `hasChosen`, which the earlier reversal did not
 * have available. The original problem with following was never "the hero
 * should ignore the variant" — it was that landing on the page pre-selected
 * whichever variant sorted first purchasable, so the hero swapped to an
 * arbitrary size nobody had asked for. `hasChosen` (added for the mandatory-
 * selection fix) names exactly the moment a real choice exists: before it, this
 * renders the product's own primary photo — the one the listing card shows —
 * and only swaps once the shopper has actually picked a size.
 *
 * The variant photographs were never lost either way: each one is also
 * rendered beside its size in the option picker.
 *
 * A CLIENT COMPONENT AGAIN, because it now reads the selection.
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
  const { selected, hasChosen } = useSelectedVariant();
  const image = variantMedia(product, hasChosen ? selected : undefined);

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
