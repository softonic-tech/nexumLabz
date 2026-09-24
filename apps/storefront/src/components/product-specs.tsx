import { useTranslations } from "next-intl";
import type { Locale, PublicProduct } from "@nexum/contracts";

import { productCoaHref } from "@/lib/api/coa";
import {
  FreeShippingSpecLine,
  SelectedVariantCoaLink,
  SelectedVariantText,
} from "@/components/product-specs-selection";

interface ProductSpecsProps {
  readonly product: PublicProduct;
  readonly locale: Locale;
}

/** Purity is a measurement, not money: a plain locale-aware number, two decimals at most. */
function formatPurity(value: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === "es" ? "es-ES" : "en-IE", {
    maximumFractionDigits: 2,
  }).format(value);
}

/**
 * The product spec block: a three-cell table (PUREZA · FORMA · DESPACHO), a
 * checklist, the lot line and the optional certificate link. Used by BOTH the
 * standard and the pack page, below the purchase column.
 *
 * A SYNCHRONOUS SERVER COMPONENT (next-intl's `useTranslations` works in one,
 * as in `Footer`), not an async one: it is rendered as a child of the page's
 * JSX, and an async component nested there cannot be rendered by the page's
 * own test suite, which awaits only the page. It renders every string here — copy, number formatting,
 * the COA route — and hands the per-variant parts to tiny client leaves as
 * `variantId → string` maps. The displayed variant is client state
 * (`SelectedVariantProvider`), so only the PICK happens in the browser.
 *
 * EVERY CLAIM IS SUBSTANTIATED BY DATA ON THIS PAGE, as the reassurance row
 * this replaced insisted:
 *  - PUREZA is the displayed variant's newest batch (`≥{purity}% {method}`),
 *    falling back to the product's declared `purityLabel` only when that
 *    variant has no batch; with neither anywhere, the cell is omitted rather
 *    than filled with a boast.
 *  - FORMA is the product's closed `form` enum, always a translated label.
 *  - DESPACHO is sitewide copy from ONE message key (`product.specs.dispatch`),
 *    which the checklist line reuses — so the day the business confirms a
 *    same-day cut-off, it is a one-line change (decision D9: do not claim
 *    same-day until then; it is a consumer-law promise).
 *  - "Probado por terceros" appears only when some variant has a batch on
 *    record, and "certificado archivado" only when one has a certificate.
 *  - Free shipping is read from the API, never hard-coded.
 *
 * THE COA LINK NEVER EMBEDS A SIGNED URL. It points at the API's stable
 * `GET /v1/products/:slug/coa?variantId=` redirect (see `productCoaHref`),
 * because this page is ISR-cached and a signed URL expires.
 */
export function ProductSpecs({ product, locale }: ProductSpecsProps) {
  const t = useTranslations("product");

  const purityByVariant: Record<string, string> = {};
  const lotByVariant: Record<string, string> = {};
  const coaHrefByVariant: Record<string, string> = {};
  for (const variant of product.variants) {
    const batch = variant.batch;
    if (batch === null) continue;
    purityByVariant[variant.id] = t("specs.purityValue", {
      value: formatPurity(batch.purityPercent, locale),
      method: batch.testMethod,
    });
    lotByVariant[variant.id] = t("specs.lot", { lot: batch.lotCode });
    if (batch.hasCoa) {
      const href = productCoaHref(product.slug, variant.id);
      if (href !== null) coaHrefByVariant[variant.id] = href;
    }
  }

  const anyBatch = Object.keys(purityByVariant).length > 0;
  const anyCoa = product.variants.some((variant) => variant.batch?.hasCoa === true);
  const purityFallback = product.purityLabel;
  const showPurity = anyBatch || purityFallback !== null;
  const dispatch = t("specs.dispatch");

  const cellClass = "min-w-0 px-3 py-3 sm:px-4";
  const labelClass = "font-mono text-[10px] uppercase tracking-[0.14em] text-muted2";
  const valueClass = "mt-1 font-mono text-sm text-ink break-words";

  return (
    <section aria-label={t("specs.heading")} className="mt-8" data-testid="product-specs">
      <dl
        className={`grid divide-x divide-line border border-line bg-base ${
          showPurity ? "grid-cols-3" : "grid-cols-2"
        }`}
      >
        {showPurity && (
          <div className={cellClass}>
            <dt className={labelClass}>{t("specs.purity")}</dt>
            <dd data-testid="spec-purity" className={valueClass}>
              <SelectedVariantText
                values={purityByVariant}
                fallback={purityFallback ?? t("specs.purityPending")}
              />
            </dd>
          </div>
        )}
        <div className={cellClass}>
          <dt className={labelClass}>{t("specs.form")}</dt>
          <dd data-testid="spec-form" className={valueClass}>
            {t(`specs.forms.${product.form}`)}
          </dd>
        </div>
        <div className={cellClass}>
          <dt className={labelClass}>{t("specs.dispatchLabel")}</dt>
          <dd data-testid="spec-dispatch" className={valueClass}>
            {dispatch}
          </dd>
        </div>
      </dl>

      {anyBatch && (
        <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.08em] text-muted2">
          <SelectedVariantText values={lotByVariant} fallback={null} />
        </p>
      )}

      <ul data-testid="spec-checklist" className="mt-4 space-y-1.5 text-xs text-muted">
        {anyBatch && (
          <li className="flex gap-2">
            <span aria-hidden="true" className="text-accent">
              ✓
            </span>
            {t("specs.checklist.thirdPartyTested")}
          </li>
        )}
        {anyCoa && (
          <li className="flex gap-2">
            <span aria-hidden="true" className="text-accent">
              ✓
            </span>
            {t("specs.checklist.coaOnFile")}
          </li>
        )}
        <li className="flex gap-2">
          <span aria-hidden="true" className="text-accent">
            ✓
          </span>
          {t("specs.checklist.dispatch", { dispatch })}
        </li>
        <FreeShippingSpecLine locale={locale} />
      </ul>

      <SelectedVariantCoaLink hrefs={coaHrefByVariant} label={t("specs.coaLink")} />
    </section>
  );
}
