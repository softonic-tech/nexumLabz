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
 * omitted rather than rendered dead. The preview is decorative; "enlarge" is
 * the one way in, so a screen reader meets one link per action, not two.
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
      <CoaThumbnail slug={certificate.slug} />

      <div className="coa-card__body">
        <h3 className="coa-card__title">{certificate.sample}</h3>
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

        {viewHref !== null && downloadHref !== null && (
          <div className="coa-card__actions">
            <CoaViewer
              slug={certificate.slug}
              productName={certificate.productName}
              href={viewHref}
              className="btn btn--ghost btn--sm"
            >
              {t("enlarge")}
            </CoaViewer>
            <a className="btn btn--ghost btn--sm" href={downloadHref}>
              {t("download")}
            </a>
          </div>
        )}
      </div>
    </article>
  );
}
