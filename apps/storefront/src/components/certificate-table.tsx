import type { Locale } from "@nexum/contracts";

import { Link } from "@/i18n/navigation";
import type { MoleculePage } from "@/lib/catalog/certificate-pages";
import { certificateView } from "@/lib/catalog/certificates";
import { formatPurity } from "@/lib/catalog/view";

interface CertificateTableProps {
  readonly pages: readonly MoleculePage[];
  readonly locale: Locale;
  /** False on a compound's own page, where every row is the same compound. */
  readonly showCompound: boolean;
  /** The `coa.table` messages, read by the page: this component stays synchronous. */
  readonly t: (key: "compound" | "lot" | "purity" | "laboratory" | "key") => string;
}

/**
 * The published lots as one table — compound, lot, measured purity,
 * laboratory, verification key — each lot linking to its own page.
 *
 * TEXT, where the register below it is images of reports: a figure printed on
 * a scanned certificate is invisible to a search engine and to a screen
 * reader, and this is the same figure as a word on the page.
 */
export function CertificateTable({ pages, locale, showCompound, t }: CertificateTableProps) {
  return (
    <div className="legal-table">
      <table>
        <thead>
          <tr>
            {showCompound && <th scope="col">{t("compound")}</th>}
            <th scope="col">{t("lot")}</th>
            <th scope="col">{t("purity")}</th>
            <th scope="col">{t("laboratory")}</th>
            <th scope="col">{t("key")}</th>
          </tr>
        </thead>
        <tbody>
          {pages.flatMap((page) =>
            page.lots.map(({ lotSlug, certificate }) => {
              const view = certificateView(certificate, locale);
              return (
                <tr key={certificate.id}>
                  {showCompound && (
                    <td>
                      <Link href={`/coa/${page.productSlug}`} className="text-accent hover:underline">
                        {view.productName ?? page.productSlug}
                      </Link>
                    </td>
                  )}
                  <td data-label={t("lot")}>
                    <Link href={`/coa/${page.productSlug}/${lotSlug}`} className="text-accent hover:underline">
                      {view.lotCode ?? view.sample}
                    </Link>
                  </td>
                  <td data-label={t("purity")} className="legal-table__figure font-figure">
                    {view.purityPercent === null ? "—" : formatPurity(view.purityPercent, locale)}
                  </td>
                  <td data-label={t("laboratory")}>{view.laboratory ?? "—"}</td>
                  <td data-label={t("key")}>{view.verificationKey ?? "—"}</td>
                </tr>
              );
            }),
          )}
        </tbody>
      </table>
    </div>
  );
}
