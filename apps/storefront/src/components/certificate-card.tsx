import { useTranslations } from "next-intl";
import type { Locale } from "@nexum/contracts";

import { CoaThumbnail } from "@/components/coa-thumbnail";
import { CoaViewer } from "@/components/coa-viewer-dialog";
import { certificateFileHref } from "@/lib/api/certificates";
import type { CertificateView } from "@/lib/catalog/certificates";
import { formatPurity } from "@/lib/catalog/view";

interface CertificateCardProps {
  readonly certificate: CertificateView;
  readonly locale: Locale;
}

/**
 * One certificate of analysis, laid out as the client's reference: the
 * document on the left, then what it says (sample, lot, measured purity,
 * laboratory, verification key) and three actions — enlarge in the in-page
 * viewer, download, and check it on the laboratory's own site. Shared by the
 * /coa page and the home teaser, so both read identically.
 *
 * Clicking the preview also opens the viewer — a mouse shortcut marked as a
 * duplicate trigger, so a screen reader meets one "enlarge" link, not two. A
 * detail with no value renders no row; with no public API origin the document
 * links cannot be built, so they are omitted rather than rendered dead.
 */
export function CertificateCard({ certificate, locale }: CertificateCardProps) {
  const t = useTranslations("coa");
  const fileUrl = certificateFileHref(certificate.id);
  const downloadHref = certificateFileHref(certificate.id, { download: true });
  const kind = certificate.fileType === "application/pdf" ? "pdf" : "image";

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
      <div className="coa-card__doc">
        {fileUrl !== null && (
          <CoaViewer
            fileUrl={fileUrl}
            kind={kind}
            productName={certificate.sample}
            href={fileUrl}
            className="coa-card__preview"
            duplicateTrigger
          >
            <CoaThumbnail fileUrl={fileUrl} kind={kind} />
          </CoaViewer>
        )}
      </div>

      <div className="coa-card__body">
        <h3 className="coa-card__title">{certificate.sample}</h3>
        {certificate.productName !== null && (
          <p className="coa-card__product">
            {t("productLabel")}: {certificate.productName}
          </p>
        )}

        <dl className="coa-card__facts">
          {rows.map(([label, value, rowKind]) => (
            <div key={label} className="coa-card__fact">
              <dt>{label}</dt>
              <dd
                className={
                  rowKind === "purity"
                    ? "coa-card__purity"
                    : rowKind === "code"
                      ? "coa-card__code"
                      : undefined
                }
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>

        <div className="coa-card__actions">
          {fileUrl !== null && (
            <CoaViewer
              fileUrl={fileUrl}
              kind={kind}
              productName={certificate.sample}
              href={fileUrl}
              className="coa-card__action"
            >
              {t("enlarge")}
            </CoaViewer>
          )}
          {downloadHref !== null && (
            <a className="coa-card__action" href={downloadHref}>
              {t("download")}
            </a>
          )}
          {certificate.verificationUrl !== null && (
            <a
              className="coa-card__action"
              href={certificate.verificationUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("verify", { site: certificate.verificationSite ?? certificate.laboratory ?? "" })}
            </a>
          )}
        </div>
      </div>
    </article>
  );
}
