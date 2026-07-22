import Image from "next/image";
import type { Locale, PublicProduct } from "@nexum/contracts";
import { Link } from "@/i18n/navigation";
import {
  categoryName,
  mediaAlt,
  primaryMedia,
  productName,
  productPrice,
  productRef,
} from "@/lib/catalog/view";

interface ProductCardProps {
  product: PublicProduct;
  /**
   * Active locale. A prop, not `useLocale()`, so this stays a pure display
   * component that renders identically on the server and in a test with no
   * provider around it.
   */
  locale: Locale;
}

/**
 * Specimen-label product card: mono metadata strip (category + REF),
 * dashed rule, price; accent border-sweep on hover.
 *
 * Everything it renders is RESOLVED, not read: `name` comes from a
 * `translations[]` row, the category name and the image alt from per-locale
 * records, and the price from the primary variant's integer minor units through
 * `@nexum/money`. All six resolutions live in `@/lib/catalog/view` so this card,
 * the vial rail and the best-sellers carousel cannot disagree about which
 * variant is "the" price or which translation is "the" name.
 */
export function ProductCard({ product, locale }: ProductCardProps) {
  const name = productName(product, locale);
  const image = primaryMedia(product);
  const category = product.categories.at(0);
  const price = productPrice(product, locale);
  const ref = productRef(product);

  return (
    <Link
      href={`/products/${product.slug}`}
      className="group relative overflow-hidden rounded-[14px] border border-line bg-paper transition hover:border-ink"
    >
      <div className="relative aspect-square overflow-hidden bg-base">
        {image ? (
          <Image
            src={image.url}
            alt={mediaAlt(image, locale, name)}
            fill
            className="object-cover transition duration-500 group-hover:scale-105"
            sizes="(max-width: 640px) 50vw, 25vw"
          />
        ) : (
          <div className="flex h-full items-center justify-center font-mono text-xs text-muted2">
            NEXUM LABS
          </div>
        )}
      </div>
      <div className="border-t border-line p-4">
        <div className="flex items-baseline justify-between font-mono text-[10px] uppercase tracking-widest text-muted2">
          <span>{category ? categoryName(category, locale) : ""}</span>
          {/* The SKU, not the id: ids are UUIDs now and "REF 3f1a5f4e-…" is noise. */}
          <span>{ref === null ? "" : `REF ${ref}`}</span>
        </div>
        <h3 className="mt-2 text-sm font-medium text-ink">{name}</h3>
        <div className="mt-2 border-t border-dashed border-line pt-2">
          {price ? (
            <span className="font-mono text-ink">{price}</span>
          ) : (
            <span className="text-sm text-muted2">—</span>
          )}
        </div>
      </div>
      <span className="pointer-events-none absolute inset-x-0 top-0 h-px origin-left scale-x-0 bg-accent transition-transform duration-500 group-hover:scale-x-100" />
    </Link>
  );
}
