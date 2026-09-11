"use client";

import { useTranslations } from "next-intl";
import type { CurrencyCode, Locale, Minor, PriceTier } from "@nexum/contracts";
import { formatMoney, multiply } from "@nexum/money";

/**
 * Volume pricing, as a table the shopper can read before committing.
 *
 * THE FIGURES HERE ARE THE FIGURES CHARGED. Every row's unit price comes from
 * the same `priceTiers` the cart resolves against through
 * `resolveUnitPrice` in `@nexum/contracts` — one implementation, imported by
 * both sides. A second "which tier applies" rule computed for display is exactly
 * how a page advertises 49,49 € and a checkout takes 54,99 €.
 *
 * THE ROW FOR THE CURRENT QUANTITY IS MARKED, so the table is live feedback
 * rather than a static price list: raising the quantity stepper moves the
 * highlight, which is the whole argument for buying more.
 *
 * SORTED HERE, NOT ASSUMED. `priceTiers` is documented as order-independent —
 * the resolver says so explicitly — so a table that rendered them in array order
 * would be correct only for whoever happened to insert them ascending.
 */
interface PriceTierTableProps {
  /** The variant's own price: the quantity-1 row, and the baseline for savings. */
  readonly basePriceGross: Minor;
  readonly tiers: readonly PriceTier[];
  readonly currency: CurrencyCode;
  readonly locale: Locale;
  /** The quantity currently in the stepper, so the applicable row can be marked. */
  readonly quantity: number;
}

interface TierRow {
  readonly quantity: number;
  readonly unit: Minor;
  readonly total: Minor;
  /** Whole percent off the base unit price; 0 on the base row itself. */
  readonly savingPercent: number;
}

export function PriceTierTable({
  basePriceGross,
  tiers,
  currency,
  locale,
  quantity,
}: PriceTierTableProps) {
  const t = useTranslations("product");

  // No tiers is the overwhelming majority of products, and a one-row "volume
  // pricing" table is a promise the product does not make.
  if (tiers.length === 0) return null;

  const rows = buildRows(basePriceGross, tiers);
  // The row the current quantity actually lands on — the same "highest
  // threshold reached" rule the resolver applies, which is why it is derived
  // from the rows rather than recomputed against the tiers.
  const activeQuantity = rows.reduce(
    (best, row) => (row.quantity <= quantity ? row.quantity : best),
    1,
  );

  return (
    <div className="mt-6 border-t border-line pt-5">
      <p className="text-xs font-medium uppercase tracking-widest text-muted2">
        {t("tiers.heading")}
      </p>
      {/* Its own scroll container: a four-column money table is the one thing on
          this page allowed to exceed the column at phone width. */}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{t("tiers.caption")}</caption>
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-muted2">
              <th scope="col" className="pb-2 pe-3 font-medium">
                {t("tiers.quantity")}
              </th>
              <th scope="col" className="pb-2 pe-3 text-end font-medium">
                {t("tiers.total")}
              </th>
              <th scope="col" className="pb-2 pe-3 text-end font-medium">
                {t("tiers.perUnit")}
              </th>
              <th scope="col" className="pb-2 text-end font-medium">
                {t("tiers.saving")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const active = row.quantity === activeQuantity;
              const best = index === rows.length - 1;
              return (
                <tr
                  key={row.quantity}
                  // `aria-current` rather than colour alone: which row applies is
                  // information, and a highlight a screen reader cannot see is
                  // not information it carries.
                  {...(active ? { "aria-current": "true" as const } : {})}
                  className={`border-t border-line ${active ? "bg-accent/5 text-ink" : "text-muted"}`}
                >
                  <th scope="row" className="py-2 pe-3 text-start font-normal">
                    <span className={active ? "font-medium text-accent" : undefined}>
                      {t("tiers.units", { count: row.quantity })}
                    </span>
                    {best && (
                      <span className="ms-2 rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-accent">
                        {t("tiers.bestPrice")}
                      </span>
                    )}
                  </th>
                  <td className="py-2 pe-3 text-end font-mono tabular-nums">
                    {formatMoney(row.total, currency, locale)}
                  </td>
                  <td className="py-2 pe-3 text-end font-mono tabular-nums">
                    {formatMoney(row.unit, currency, locale)}
                  </td>
                  <td className="py-2 text-end font-mono tabular-nums">
                    {row.savingPercent > 0 ? `−${row.savingPercent} %` : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * The base row plus one row per tier, ascending.
 *
 * The saving is computed against the BASE unit price, not against the previous
 * row: "−30 %" has to mean "against what one unit costs", which is the only
 * baseline a shopper can check against the headline price.
 */
function buildRows(basePriceGross: Minor, tiers: readonly PriceTier[]): readonly TierRow[] {
  const sorted = [...tiers].sort((a, b) => a.minQuantity - b.minQuantity);

  const rows: TierRow[] = [
    { quantity: 1, unit: basePriceGross, total: basePriceGross, savingPercent: 0 },
  ];

  for (const tier of sorted) {
    rows.push({
      quantity: tier.minQuantity,
      unit: tier.unitPriceGross,
      total: multiply(tier.unitPriceGross, tier.minQuantity),
      // A zero base would make this a division by zero; a free product has no
      // discount to state, so it reports none rather than NaN or Infinity.
      savingPercent:
        basePriceGross === 0
          ? 0
          : Math.round((1 - tier.unitPriceGross / basePriceGross) * 100),
    });
  }

  return rows;
}
