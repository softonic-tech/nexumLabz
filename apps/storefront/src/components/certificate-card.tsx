import { useTranslations } from "next-intl";
import type { Locale } from "@nexum/contracts";

import { CoaViewer } from "@/components/coa-viewer-dialog";
import { certificateFileHref, certificatePreviewHref } from "@/lib/api/certificates";
import type { CertificateView } from "@/lib/catalog/certificates";
import { formatPurity } from "@/lib/catalog/view";

interface CertificateCardProps {
  readonly certificate: CertificateView;
  readonly locale: Locale;
  /**
   * `row` — the /coa register: preview, details and a purity/actions column
   * side by side. `compact` — the home teaser's stacked card.
   */
  readonly variant?: "row" | "compact";
}

/**
 * One certificate of analysis: a preview of the document, what it says
 * (sample as the title, measured purity, lot, laboratory), the verification
 * key together with the laboratory's page that checks it, and two actions —
 * enlarge in the in-page viewer, and download.
 *
 * THE PREVIEW IS A PLAIN IMAGE served by the API (a WebP of the PDF's first
 * page, rendered once server-side), so it appears with the page instead of
 * after the 1.2 MB PDF.js engine downloads — that wait was the "certificates
 * don't load until I refresh" bug. PDF.js now loads only when someone opens
 * the viewer. Clicking the preview also opens it, as a duplicate trigger a
 * screen reader skips. A detail with no value renders no row.
 */
export function CertificateCard({ certificate, locale, variant = "row" }: CertificateCardProps) {
  const t = useTranslations("coa");
  const fileUrl = certificateFileHref(certificate.id);
  const downloadHref = certificateFileHref(certificate.id, { download: true });
  const previewUrl = certificatePreviewHref(certificate.id);
  const kind = certificate.fileType === "application/pdf" ? "pdf" : "image";
  const purity =
    certificate.purityPercent === null ? null : formatPurity(certificate.purityPercent, locale);

  // The sample IS the card's title, so it is not repeated as a fact.
  const facts: ReadonlyArray<readonly [label: string, value: string]> = [
    ...(certificate.lotCode === null ? [] : [[t("fields.lot"), certificate.lotCode] as const]),
    ...(certificate.laboratory === null
      ? []
      : [[t("fields.laboratory"), certificate.laboratory] as const]),
  ];
  const hasVerification = certificate.verificationKey !== null || certificate.verificationUrl !== null;

  const preview =
    previewUrl === null ? (
      <div className="coa-preview" aria-hidden="true" />
    ) : (
      <div className="coa-preview">
        {/* eslint-disable-next-line @next/next/no-img-element -- an API-served document preview, not an optimisable asset */}
        <img src={previewUrl} alt="" loading="lazy" decoding="async" width={900} height={1273} />
      </div>
    );

  return (
    <article className={`coa-card coa-card--${variant}`}>
      <div className="coa-card__doc">
        {fileUrl === null ? (
          preview
        ) : (
          <CoaViewer
            fileUrl={fileUrl}
            kind={kind}
            productName={certificate.sample}
            href={fileUrl}
            className="coa-card__preview"
            duplicateTrigger
          >
            {preview}
          </CoaViewer>
        )}
      </div>

      <div className="coa-card__main">
        <header className="coa-card__head">
          <h3 className="coa-card__title">{certificate.sample}</h3>
          {certificate.productName !== null && (
            <p className="coa-card__product">
              {t("productLabel")}: {certificate.productName}
            </p>
          )}
        </header>
        {facts.length > 0 && (
          <dl className="coa-card__facts">
            {facts.map(([label, value]) => (
              <div key={label} className="coa-card__fact">
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {/*
          The key and the laboratory's page sit together: the key is what a
          customer types (or the link pre-fills) on that page, so splitting them
          — the key in the facts, the link among the buttons — hid the relation.
        */}
        {hasVerification && (
          <div className="coa-card__verify">
            {certificate.verificationKey !== null && (
              <dl className="coa-card__fact">
                <dt>{t("fields.verificationKey")}</dt>
                <dd className="coa-card__code">{certificate.verificationKey}</dd>
              </dl>
            )}
            {certificate.verificationUrl !== null && (
              <a
                className="coa-card__verify-link"
                href={certificate.verificationUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("verify", { site: certificate.verificationSite ?? certificate.laboratory ?? "" })}
                <span aria-hidden="true"> ↗</span>
              </a>
            )}
          </div>
        )}
      </div>

      <div className="coa-card__side">
        {purity !== null && (
          <div className="coa-card__purity">
            <span className="coa-card__purity-label">{t("fields.purity")}</span>
            <span className="coa-card__purity-value">{purity}</span>
          </div>
        )}
        <div className="coa-card__actions">
          {fileUrl !== null && (
            <CoaViewer
              fileUrl={fileUrl}
              kind={kind}
              productName={certificate.sample}
              href={fileUrl}
              className="btn btn--primary btn--sm"
            >
              {t("enlarge")}
            </CoaViewer>
          )}
          {downloadHref !== null && (
            <a className="btn btn--ghost btn--sm" href={downloadHref}>
              {t("download")}
            </a>
          )}
        </div>
      </div>
    </article>
  );
}
