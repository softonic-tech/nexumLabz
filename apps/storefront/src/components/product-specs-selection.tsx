"use client";

import { useTranslations } from "next-intl";
import type { Locale } from "@nexum/contracts";
import { formatMoney } from "@nexum/money";

import { useFreeShippingThreshold } from "@/lib/cart/use-free-shipping-threshold";

/**
 * The one client LEAF of `ProductSpecs`: the free-shipping line, whose
 * threshold is fetched in the browser so it cannot turn the ISR page dynamic.
 *
 * The per-variant leaves that used to live here (purity, lot and certificate
 * link for the SELECTED variant) are gone: the purity claim is now fixed
 * sitewide and the certificate belongs to the product, so nothing in the
 * spec block depends on which variant is on screen.
 */

interface FreeShippingSpecLineProps {
  readonly locale: Locale;
}

/**
 * "Envío gratis en pedidos desde {amount}" — ONLY with a threshold from the
 * API. Never a hard-coded figure: the rate rows are what checkout applies, and
 * a number typed here would keep promising free shipping after an operator
 * changed them. Fetched in the browser (not on the server) so it cannot turn
 * this ISR page dynamic; until it arrives, or when no store-wide threshold
 * exists, the line is simply absent.
 */
export function FreeShippingSpecLine({ locale }: FreeShippingSpecLineProps) {
  const t = useTranslations("product.specs.checklist");
  const threshold = useFreeShippingThreshold();
  if (threshold === null) return null;
  return (
    <li data-testid="spec-free-shipping" className="flex gap-2">
      <span aria-hidden="true" className="text-accent">
        ✓
      </span>
      {t("freeShipping", {
        amount: formatMoney(threshold.amount, threshold.currency, locale),
      })}
    </li>
  );
}
