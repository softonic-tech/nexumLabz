import { useTranslations } from "next-intl";
import type { Locale } from "@nexum/contracts";

import { CoaThumbnail } from "@/components/coa-thumbnail";
import { CoaViewer } from "@/components/coa-viewer-dialog";
import { productCoaDownloadHref, productCoaHref } from "@/lib/api/coa";
import type { CertificateView } from "@/lib/catalog/certificates";
import { formatPurity } from "@/lib/catalog/view";

interface CertificateCardProps {
  readonly certificate: CertificateView;
  readonly locale: Locale;
}

/**
 * One certificate of analysis: a preview of the document, what it says
 * (sample, lot, measured purity, laboratory, verification key) and the two
 * actions — enlarge in the in-page viewer, or download the PDF. Shared by the
 * certificates page and the home section, so both read identically.
 *
 * A detail with no value renders no row rather than an empty one. Without a
 * public API origin the document links cannot be built, so the actions are
 * omitted rather than rendered dead. The PREVIEW is the way in: clicking the
 * document opens the in-page viewer, and its link carries the "enlarge" name
 * for screen readers. Download is an icon button beside the title, named by
 * its aria-label.
 */
export function CertificateCard({ certificate, locale }: CertificateCardProps) {
  const t = useTranslations("coa");
  const viewHref = productCoaHref(certificate.slug);
  const downloadHref = productCoaDownloadHref(certificate.slug);

  const rows: ReadonlyArray<readonly [label: string, value: string, kind?: "purity" | "code"]> = [
    [t("fields.sample"), certificate.sample],
    ...(certificate.lotCode === null ? [] : [[t("fields.lot"), certificate.lotCode] as const]),
    ...(certificate.purityPercent === null
      ? []
      : [[t("fields.purity"), formatPurity(certificate.purityPercent, locale), "purity"] as const]),
    ...(certificate.laboratory === null
      ? []
      : [[t("fields.laboratory"), certificate.laboratory] as const]),
    ...(certificate.verificationKey === null
      ? []
      : [[t("fields.verificationKey"), certificate.verificationKey, "code"] as const]),
  ];

  return (
    <article className="coa-card">
      {viewHref === null ? (
        <CoaThumbnail slug={certificate.slug} />
      ) : (
        <CoaViewer
          slug={certificate.slug}
          productName={certificate.productName}
          href={viewHref}
          className="coa-card__preview"
        >
          <CoaThumbnail slug={certificate.slug} />
          <span className="sr-only">{t("enlarge")}</span>
        </CoaViewer>
      )}

      <div className="coa-card__body">
        <div className="coa-card__head">
          <h3 className="coa-card__title">{certificate.sample}</h3>
          {downloadHref !== null && (
            <a
              className="coa-card__download"
              href={downloadHref}
              aria-label={t("download")}
              title={t("download")}
            >
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" width="18" height="18">
                <path
                  d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19h14"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </a>
          )}
        </div>
        <p className="coa-card__product">
          {t("productLabel")}: {certificate.productName}
        </p>

        <dl className="coa-card__facts">
          {rows.map(([label, value, kind]) => (
            <div key={label} className="coa-card__fact">
              <dt>{label}</dt>
              <dd
                className={
                  kind === "purity"
                    ? "coa-card__purity"
                    : kind === "code"
                      ? "coa-card__code"
                      : undefined
                }
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </article>
  );
}
