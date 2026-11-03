"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import type { Locale, PublicProduct } from "@nexum/contracts";
import { formatMoney } from "@nexum/money";
import { Link } from "@/i18n/navigation";
import { QuickAddButton } from "@/components/quick-add-button";
import {
  categoryName,
  mediaAlt,
  primaryMedia,
  primaryVariant,
  productName,
  productPrice,
} from "@/lib/catalog/view";
import { cardVolumeOffers } from "@/lib/catalog/volume";
import { StarRating } from "@/components/star-rating";
import { productRating } from "@/lib/catalog/ratings";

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
 * Specimen-label product card: mono category metadata strip,
 * dashed rule, price; accent border-sweep on hover.
 *
 * Everything it renders is RESOLVED, not read: `name` comes from a
 * `translations[]` row, the category name and the image alt from per-locale
 * records, and the price from the primary variant's integer minor units through
 * `@nexum/money`. All six resolutions live in `@/lib/catalog/view` so every
 * surface that shows a product agrees about which variant is "the" price and
 * which translation is "the" name.
 *
 * THE QUANTITY DISCOUNT IS ON THE CARD (NX-18, modelled on pepnova.uk): a
 * small "buy more, save more" box listing the primary variant's 2- and 3-unit
 * prices and savings, from the same derivation as the product page's picker
 * (`cardVolumeOffers` → `volumeTiles`). Display only — the quantity is chosen
 * in the quick-add picker or on the product page.
 */
export function ProductCard({ product, locale }: ProductCardProps) {
  // Null — and nothing rendered — until a product has real reviews.
  const rating = productRating(product.slug);
  const t = useTranslations("product");
  const name = productName(product, locale);
  const image = primaryMedia(product);
  const category = product.categories.at(0);
  const price = productPrice(product, locale);
  const offers = cardVolumeOffers(product);
  const currency = primaryVariant(product)?.price.currency;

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
          </div>
          <h3 className="mt-2 text-sm font-medium text-ink">{name}</h3>
          {rating !== null && (
            <div className="mt-1.5">
              <StarRating rating={rating} locale={locale} />
            </div>
          )}
          <div className="mt-2 border-t border-dashed border-line pt-2">
            {price ? (
              <span className="font-figure text-ink">{price}</span>
            ) : (
              <span className="text-sm text-muted2">—</span>
            )}
          </div>
          {offers.length > 0 && currency !== undefined && (
            <div
              className="mt-3 rounded-lg border border-line bg-surface p-2"
              data-testid="card-volume-offers"
            >
              <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-ink">
                <svg viewBox="0 0 24 24" className="h-3 w-3 shrink-0 text-accent" fill="currentColor" aria-hidden="true">
                  <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" />
                </svg>
                {t("tiers.stockUpHeading")}
              </p>
              <ul className="mt-1.5 flex flex-col gap-1">
                {offers.map((offer) => (
                  <li key={offer.quantity} className="flex items-center gap-1.5 text-[11px]">
                    <span
                      aria-hidden="true"
                      className="shrink-0 rounded bg-paper px-1.5 py-0.5 font-mono font-semibold text-ink"
                    >
                      {offer.quantity}×
                    </span>
                    <span className="sr-only">{t("tiers.buy", { count: offer.quantity })}:</span>
                    <span className="min-w-0 flex-1 truncate font-figure text-muted">
                      {t("tiers.each", { price: formatMoney(offer.unit, currency, locale) })}
                    </span>
                    <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 font-medium text-emerald-700">
                      −{offer.savingPercent}%
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Link>
      <div className="mt-auto">
        <QuickAddButton product={product} locale={locale} />
      </div>
      <span className="pointer-events-none absolute inset-x-0 top-0 h-px origin-left scale-x-0 bg-accent transition-transform duration-500 group-hover:scale-x-100" />
    </div>
  );
}
