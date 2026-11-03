import { useTranslations } from "next-intl";
import type { Locale } from "@nexum/contracts";
import type { ProductRating } from "@/lib/catalog/ratings";

interface StarRatingProps {
  readonly rating: ProductRating;
  readonly locale: Locale;
  /** `sm` for product cards, `md` under a product title. */
  readonly size?: "sm" | "md";
  /** Show "(883)" beside the stars. */
  readonly showCount?: boolean;
}

/**
 * Five stars filled to the average, plus the count.
 *
 * ONE IMAGE TO A SCREEN READER: the stars are `role="img"` with a sentence for
 * a name ("Rated 4.9 out of 5, from 883 reviews"), never five separate shapes
 * read out one by one. The fill is a clipped overlay, so 4.9 shows as four and
 * nine-tenths stars rather than being rounded to five.
 */
export function StarRating({ rating, locale, size = "sm", showCount = true }: StarRatingProps) {
  const t = useTranslations("reviews");
  const average = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(
    rating.average,
  );
  const fill = `${Math.round(Math.max(0, Math.min(100, (rating.average / 5) * 100)) * 10) / 10}%`;

  return (
    <span className={`stars stars--${size}`}>
      <span role="img" aria-label={t("label", { average, count: rating.count })} className="stars__track">
        <Row className="stars__base" />
        <span className="stars__fill" style={{ width: fill }}>
          <Row className="stars__on" />
        </span>
      </span>
      {showCount && (
        <span className="stars__count" aria-hidden="true">
          ({new Intl.NumberFormat(locale).format(rating.count)})
        </span>
      )}
    </span>
  );
}

function Row({ className }: { readonly className: string }) {
  return (
    <span className={className} aria-hidden="true">
      {[0, 1, 2, 3, 4].map((index) => (
        <svg key={index} viewBox="0 0 24 24">
          <path
            d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"
            fill="currentColor"
          />
        </svg>
      ))}
    </span>
  );
}
