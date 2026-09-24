import { useTranslations } from "next-intl";
import type { CartTotals, Locale, Money } from "@nexum/contracts";
import { formatMoney } from "@nexum/money";

import { freeShippingProgress } from "@/lib/cart/free-shipping";

/**
 * "Te faltan X € para el envío gratis" / "Envío gratis".
 *
 * Pure: the caller supplies the cart's totals and the threshold (from
 * `useFreeShippingThreshold`, i.e. from the API). Renders nothing when there is
 * no store-wide threshold to speak of — a hint that might be wrong for the
 * customer's destination is worse than no hint.
 */
export interface FreeShippingHintProps {
  readonly totals: CartTotals;
  readonly threshold: Money | null;
  readonly locale: Locale;
}

export function FreeShippingHint({ totals, threshold, locale }: FreeShippingHintProps) {
  const t = useTranslations("cart.freeShipping");
  const progress = freeShippingProgress(totals, threshold);

  if (progress === null) return null;

  return (
    <p data-testid="free-shipping-hint" className="text-sm text-muted">
      {progress.kind === "qualified" ? (
        <span className="font-medium text-accent">{t("qualified")}</span>
      ) : (
        t("remaining", { amount: formatMoney(progress.remaining, totals.currency, locale) })
      )}
    </p>
  );
}
