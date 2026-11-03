import { useTranslations } from "next-intl";
import type { Locale } from "@nexum/contracts";
import { StarRating } from "@/components/star-rating";
import type { ProductRating, ProductReview } from "@/lib/catalog/ratings";

interface ProductRatingsProps {
  readonly rating: ProductRating;
  readonly reviews: readonly ProductReview[];
  readonly locale: Locale;
}

/**
 * The product page's ratings block, after the description (client request,
 * 2026-11-03, modelled on their reference): the average large, its stars, the
 * total, then the reviews themselves. Rendered only when the product HAS a
 * rating — see `@/lib/catalog/ratings` for where ratings come from.
 */
export function ProductRatings({ rating, reviews, locale }: ProductRatingsProps) {
  const t = useTranslations("reviews");
  const average = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(
    rating.average,
  );

  return (
    <div id="ratings" className="mt-16 border-t border-line pt-10" data-testid="product-ratings">
      <h2 className="text-sm font-medium uppercase tracking-widest text-muted2">{t("heading")}</h2>
      <div className="ratings-summary">
        <span className="ratings-summary__average font-figure">{average}</span>
        <span className="ratings-summary__detail">
          <StarRating rating={rating} locale={locale} size="md" showCount={false} />
          <span className="ratings-summary__total">
            {t("outOf")} · {t("total", { count: rating.count })}
          </span>
        </span>
      </div>
      {reviews.length > 0 && (
        <ul className="ratings-list">
          {reviews.map((review) => (
            <li key={review.author} className="ratings-list__item">
              <StarRating rating={{ average: review.rating, count: 1 }} locale={locale} showCount={false} />
              <p className="ratings-list__body">{review.body}</p>
              <p className="ratings-list__author">{review.author}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
