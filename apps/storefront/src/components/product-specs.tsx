import { useTranslations } from "next-intl";
import type { Locale, PublicProduct } from "@nexum/contracts";

import { productCoaFileHref, productCoaHref } from "@/lib/api/coa";
import { productName } from "@/lib/catalog/view";
import { CoaViewer } from "@/components/coa-viewer-dialog";
import { FreeShippingSpecLine } from "@/components/product-specs-selection";

interface ProductSpecsProps {
  readonly product: PublicProduct;
  readonly locale: Locale;
}

/**
 * The product spec block: a three-cell table (PUREZA · FORMA · DESPACHO), a
 * checklist and the optional certificate button. Used by BOTH the standard
 * and the pack page, below the purchase column.
 *
 * A SYNCHRONOUS SERVER COMPONENT (next-intl's `useTranslations` works in one,
 * as in `Footer`), not an async one: it is rendered as a child of the page's
 * JSX, and an async component nested there cannot be rendered by the page's
 * own test suite, which awaits only the page. The client leaves are the
 * free-shipping line, whose threshold is fetched in the browser, and the
 * certificate viewer (`CoaViewer`): a real link to the 302 below that, with
 * JavaScript, opens the PDF in an in-page PDF.js dialog instead.
 *
 * EVERY CLAIM IS ONE THE CLIENT DECIDED (spec 2026-09-24 §9):
 *  - PUREZA is FIXED sitewide at "≥99% HPLC" (`product.specs.purityValue`),
 *    the same on every product and every variant. It no longer reads a lot
 *    record, so there is no per-variant state here and no lot line.
 *  - FORMA is the product's closed `form` enum, always a translated label.
 *  - DESPACHO is SAME DAY (decision D9), from `product.specs.dispatch`; the
 *    checklist states it as its own sentence (`checklist.sameDayDispatch`).
 *  - "Probado por terceros" is unconditional. "Certificado de análisis
 *    archivado" and the button appear only when `product.hasCoa` — the admin
 *    uploaded the product's certificate AND switched it on.
 *  - Free shipping is read from the API, never hard-coded.
 *
 * THE CERTIFICATE LINK NEVER EMBEDS A SIGNED URL. It points at the API's
 * stable `GET /v1/products/:slug/coa` redirect (see `productCoaHref`),
 * because this page is ISR-cached and a signed URL expires.
 */
export function ProductSpecs({ product, locale }: ProductSpecsProps) {
  const t = useTranslations("product");

  const coaHref = product.hasCoa ? productCoaHref(product.slug) : null;
  const coaFileUrl = product.hasCoa ? productCoaFileHref(product.slug) : null;

  const cellClass = "min-w-0 px-3 py-3 sm:px-4";
  const labelClass = "font-mono text-[10px] uppercase tracking-[0.14em] text-muted2";
  const valueClass = "mt-1 font-mono text-sm text-ink break-words";

  return (
    <section aria-label={t("specs.heading")} className="mt-8" data-testid="product-specs">
      <dl className="grid grid-cols-3 divide-x divide-line border border-line bg-base">
        <div className={cellClass}>
          <dt className={labelClass}>{t("specs.purity")}</dt>
          <dd data-testid="spec-purity" className={valueClass}>
            {t("specs.purityValue")}
          </dd>
        </div>
        <div className={cellClass}>
          <dt className={labelClass}>{t("specs.form")}</dt>
          <dd data-testid="spec-form" className={valueClass}>
            {t(`specs.forms.${product.form}`)}
          </dd>
        </div>
        <div className={cellClass}>
          <dt className={labelClass}>{t("specs.dispatchLabel")}</dt>
          <dd data-testid="spec-dispatch" className={valueClass}>
            {t("specs.dispatch")}
          </dd>
        </div>
      </dl>

      <ul data-testid="spec-checklist" className="mt-4 space-y-1.5 text-xs text-muted">
        <CheckLine>{t("specs.checklist.thirdPartyTested")}</CheckLine>
        {product.hasCoa && <CheckLine>{t("specs.checklist.coaOnFile")}</CheckLine>}
        <CheckLine>{t("specs.checklist.sameDayDispatch")}</CheckLine>
        <FreeShippingSpecLine locale={locale} />
      </ul>

      {coaHref !== null && coaFileUrl !== null && (
        <CoaViewer
          fileUrl={coaFileUrl}
          productName={productName(product, locale)}
          href={coaHref}
          className="mt-4 inline-flex items-center gap-2 border border-line px-3 py-2 font-mono text-[11px] uppercase tracking-[0.1em] text-accent transition-colors hover:border-accent"
        >
          <DocumentIcon />
          {t("specs.coaLink")}
        </CoaViewer>
      )}
    </section>
  );
}

function CheckLine({ children }: { readonly children: string }) {
  return (
    <li className="flex gap-2">
      <span aria-hidden="true" className="text-accent">
        ✓
      </span>
      {children}
    </li>
  );
}

/** A small page-with-lines glyph, decorative: the link's text names it. */
function DocumentIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6M9 17h6" />
    </svg>
  );
}
