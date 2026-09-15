"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import type { Locale, PublicProduct } from "@nexum/contracts";
import { Link } from "@/i18n/navigation";
import { QuickAddButton } from "@/components/quick-add-button";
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
   * Active locale. A prop, not `useLocale()`, so every resolution below reads
   * the SAME locale the caller already resolved — this card never has to
   * agree with itself about which one is active.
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
  const t = useTranslations("product");
  const name = productName(product, locale);
  const image = primaryMedia(product);
  const category = product.categories.at(0);
  const price = productPrice(product, locale);
  const ref = productRef(product);

  return (
    // A DIV, NOT THE LINK, owns `group`/`relative` now. `QuickAddButton` below
    // is a SIBLING of the link rather than a child of it — `<button>` inside
    // `<a>` is invalid HTML, and every click on it would need its own
    // `preventDefault`/`stopPropagation` to stop the anchor navigating too.
    // As a sibling, it is simply never part of the anchor's hit-test at all.
    //
    // FLEX COLUMN, so the quick-add button below sits in normal document flow
    // at the bottom of the card rather than floating over the copy — it used
    // to be an absolutely positioned circle in the image's corner. The picker
    // it opens is still `absolute inset-0` against THIS div (see
    // `quick-add-button.tsx`), so moving the trigger does not move what it opens.
    <div className="group relative flex flex-col overflow-hidden rounded-[14px] border border-line bg-paper transition hover:border-ink">
      {/* `pcard__badge` is the SAME class the homepage's best-sellers carousel
          already uses for this exact claim — one class, one "verified" look,
          rather than a second copy that could drift from it. Unconditional,
          matching that shipped precedent: the client asked for it on every
          product, not only the ones with an uploaded certificate. */}
      <span className="pcard__badge">{t("verified")}</span>
      <Link href={`/products/${product.slug}`} className="block">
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
      </Link>
      <div className="mt-auto">
        <QuickAddButton product={product} locale={locale} />
      </div>
      <span className="pointer-events-none absolute inset-x-0 top-0 h-px origin-left scale-x-0 bg-accent transition-transform duration-500 group-hover:scale-x-100" />
    </div>
  );
}
