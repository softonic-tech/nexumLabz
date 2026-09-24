"use client";

import { useTranslations } from "next-intl";
import type { Locale } from "@nexum/contracts";
import { formatMoney } from "@nexum/money";

import { useSelectedVariant } from "@/components/selected-variant";
import { useFreeShippingThreshold } from "@/lib/cart/use-free-shipping-threshold";

/**
 * The client LEAVES of `ProductSpecs`. Everything a shopper reads is computed
 * on the server and handed in as a plain `variantId → string` map; these only
 * pick the entry for the variant currently selected. That keeps the copy and
 * the number formatting on the server, and keeps the one piece of state —
 * which variant is on screen — in the one place it already lives
 * (`SelectedVariantProvider`).
 */

interface SelectedVariantTextProps {
  /** Pre-formatted text per variant id. */
  readonly values: Readonly<Record<string, string>>;
  /** Shown when the selected variant has no entry. Null renders nothing. */
  readonly fallback: string | null;
}

export function SelectedVariantText({ values, fallback }: SelectedVariantTextProps) {
  const { selected } = useSelectedVariant();
  const value = selected === undefined ? undefined : values[selected.id];
  return <>{value ?? fallback}</>;
}

interface SelectedVariantCoaLinkProps {
  /** The stable COA route per variant id — present only for variants that HAVE one. */
  readonly hrefs: Readonly<Record<string, string>>;
  readonly label: string;
}

/**
 * "Ver certificado de análisis" for the SELECTED variant. A certificate
 * belongs to a lot, and a lot to one variant, so showing the first variant's
 * PDF on every size was a wrong document, not a shortcut. Hidden when the
 * selected variant has none.
 */
export function SelectedVariantCoaLink({ hrefs, label }: SelectedVariantCoaLinkProps) {
  const { selected } = useSelectedVariant();
  const href = selected === undefined ? undefined : hrefs[selected.id];
  if (href === undefined) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="mt-4 inline-flex items-center gap-2 border border-line px-3 py-2 font-mono text-[11px] uppercase tracking-[0.1em] text-accent transition-colors hover:border-accent"
    >
      <span aria-hidden="true">↗</span>
      {label}
    </a>
  );
}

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
