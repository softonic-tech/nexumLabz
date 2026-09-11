import Image from "next/image";
import type { Locale, PublicProduct } from "@nexum/contracts";
import { mediaAlt, primaryMedia } from "@/lib/catalog/view";

/**
 * The detail page's lead image: THE PRODUCT'S OWN, always.
 *
 * IT USED TO FOLLOW THE SELECTED VARIANT, and that was a deliberate decision
 * reversed deliberately. The argument for following was "a 10 mg vial next to a
 * 20 mg price is a picture of the wrong product"; in practice it meant landing
 * on a page whose hero was whichever variant happened to sort first, so the
 * product's own photograph — the one chosen as primary, and the one the listing
 * card shows — never appeared on its own page. The listing and the detail page
 * now agree about what a product looks like.
 *
 * The variant photographs are not lost: each one is rendered beside its size in
 * the option picker, which is where "what does this size look like?" is actually
 * asked.
 *
 * A SERVER COMPONENT AGAIN. It was a client component only because it read the
 * selection; with nothing stateful left it renders on the server, and the page
 * ships less JavaScript than it did before this change.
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
  const image = primaryMedia(product);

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
