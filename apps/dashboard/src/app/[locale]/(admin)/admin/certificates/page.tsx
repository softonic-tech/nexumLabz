import { getTranslations } from "next-intl/server";
import type { AdminCertificate } from "@nexum/contracts";

import { AdminErrorState } from "@/components/admin/admin-error-state";
import { CertificateDeleteButton } from "@/components/admin/certificate-delete-button";
import { CertificatePublishSwitch } from "@/components/admin/certificate-publish-switch";
import { PageTemplate } from "@/components/shell/page-template";
import { Badge } from "@/components/ui/badge";
import { buttonClassName } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { EmptyState } from "@/components/ui/states";
import { DataTable, type Column } from "@/components/ui/table";
import { Link } from "@/i18n/navigation";
import { listCertificates } from "@/lib/admin/api";
import { loadCertificateProductOptions } from "@/lib/admin/certificate-products";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import { asLocale } from "@/lib/admin/inventory-display";
import { createServerApiClient } from "@/lib/api/client";

/**
 * The certificates of analysis behind the storefront's "Análisis COA" page.
 *
 * Not paginated — the API returns the whole list, in the shop's own order
 * (`sortOrder`, then newest), so this table reads top to bottom exactly as the
 * storefront will. The "Publicado" switch commits on flip, like the blog's;
 * the "Documento" column is there because a published certificate WITHOUT a
 * file still shows nothing in the shop, and that is the one surprise worth
 * stating in the row itself.
 */
export const dynamic = "force-dynamic";

const PATHNAME = "/admin/certificates";
const NO_VALUE = "—";

export default async function AdminCertificatesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = asLocale(rawLocale);
  const t = await getTranslations("admin.certificates");

  const http = createAdminHttp(await createServerApiClient());

  let certificates: readonly AdminCertificate[];
  try {
    certificates = await listCertificates(http);
  } catch (cause) {
    return (
      <PageTemplate title={t("title")} description={t("description")} width="admin">
        <AdminErrorState cause={cause} title={t("loadErrorTitle")} />
      </PageTemplate>
    );
  }

  // Secondary: a product-list failure leaves the column showing "—" rather
  // than taking the page down.
  const products = await loadCertificateProductOptions(http, locale);
  const productNames = new Map((products ?? []).map((product) => [product.id, product.name]));
  const purity = new Intl.NumberFormat(locale === "en" ? "en-IE" : locale === "fr" ? "fr-FR" : "es-ES", {
    maximumFractionDigits: 2,
  });

  const columns: readonly Column<AdminCertificate>[] = [
    {
      key: "sample",
      header: t("colSample"),
      kind: "identifier",
      cell: (certificate) => (
        <Link
          href={`${PATHNAME}/${certificate.id}`}
          aria-label={t("viewRow", { sample: certificate.sample })}
        >
          {certificate.sample}
        </Link>
      ),
    },
    {
      key: "product",
      header: t("colProduct"),
      cell: (certificate) =>
        certificate.productId === null
          ? NO_VALUE
          : (productNames.get(certificate.productId) ?? t("productUnknown")),
    },
    {
      key: "lot",
      header: t("colLot"),
      cell: (certificate) => (
        <span className="font-mono">{certificate.lotCode ?? NO_VALUE}</span>
      ),
    },
    {
      key: "purity",
      header: t("colPurity"),
      kind: "numeric",
      cell: (certificate) =>
        certificate.purityPercent === null
          ? NO_VALUE
          : `${purity.format(certificate.purityPercent)} %`,
    },
    {
      key: "laboratory",
      header: t("colLaboratory"),
      cell: (certificate) => certificate.laboratory ?? NO_VALUE,
    },
    {
      key: "file",
      header: t("colFile"),
      cell: (certificate) =>
        certificate.fileType === null ? (
          <Badge tone="warning" density="compact" label={t("fileState.NONE")} />
        ) : (
          <Badge
            tone="neutral"
            density="compact"
            label={certificate.fileType === "application/pdf" ? t("fileState.PDF") : t("fileState.IMAGE")}
          />
        ),
    },
    {
      key: "sortOrder",
      header: t("colSortOrder"),
      kind: "numeric",
      cell: (certificate) => String(certificate.sortOrder),
    },
    {
      key: "actions",
      header: t("colPublished"),
      cell: (certificate) => (
        <div className="flex flex-wrap items-center gap-2">
          <CertificatePublishSwitch
            certificateId={certificate.id}
            published={certificate.published}
            sample={certificate.sample}
            labelHidden
          />
          <CertificateDeleteButton certificateId={certificate.id} sample={certificate.sample} />
        </div>
      ),
    },
  ];

  return (
    <PageTemplate
      title={t("title")}
      description={t("description")}
      width="admin"
      actions={
        <Link
          href={`${PATHNAME}/new`}
          className={buttonClassName({ variant: "prominent", size: "compact", leadingIcon: true })}
        >
          <Icon name="plus" size={14} />
          {t("new")}
        </Link>
      }
    >
      <DataTable
        caption={t("title")}
        columns={columns}
        rows={certificates}
        rowKey={(certificate) => certificate.id}
        minWidth="wide"
        empty={
          <EmptyState
            title={t("emptyTitle")}
            body={t("emptyBody")}
            reason="nothing-yet"
            density="table"
          />
        }
      />
    </PageTemplate>
  );
}
