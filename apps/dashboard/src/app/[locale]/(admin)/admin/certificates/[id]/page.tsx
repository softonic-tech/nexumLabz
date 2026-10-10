import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { AdminCertificate } from "@nexum/contracts";

import { AdminErrorState } from "@/components/admin/admin-error-state";
import { CertificateEditor } from "@/components/admin/certificate-editor";
import { CertificateFileField } from "@/components/admin/certificate-file-field";
import { PageTemplate } from "@/components/shell/page-template";
import { Badge } from "@/components/ui/badge";
import { buttonClassName } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { Link } from "@/i18n/navigation";
import { getCertificate } from "@/lib/admin/api";
import { loadCertificateProductOptions } from "@/lib/admin/certificate-products";
import { AdminApiError } from "@/lib/admin/http";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import { asLocale } from "@/lib/admin/inventory-display";
import { createServerApiClient } from "@/lib/api/client";

/**
 * Edit one certificate and upload its document.
 *
 * THE 404 BRANCH KEYS ON THE ERROR CODE, not the HTTP status — same reasoning
 * `admin/affiliates/[id]/page.tsx` gives. The title badge states whether the
 * shop shows it right now, which needs BOTH a file and `published`.
 */
export default async function EditCertificatePage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale: rawLocale, id } = await params;
  const t = await getTranslations("admin.certificates");

  const http = createAdminHttp(await createServerApiClient());

  let certificate: AdminCertificate;
  try {
    certificate = await getCertificate(http, id);
  } catch (cause) {
    if (cause instanceof AdminApiError && cause.code === "NOT_FOUND") {
      notFound();
    }
    return (
      <PageTemplate title={t("title")} width="admin">
        <AdminErrorState cause={cause} title={t("detailErrorTitle")} />
      </PageTemplate>
    );
  }

  const products = await loadCertificateProductOptions(http, asLocale(rawLocale));
  const hasFile = certificate.fileUrl !== null;
  const live = hasFile && certificate.published;

  return (
    <PageTemplate
      title={certificate.sample}
      description={t("editDescription")}
      width="admin"
      titleAdornment={
        <Badge
          tone={live ? "success" : "neutral"}
          density="compact"
          label={live ? t("state.LIVE") : t("state.HIDDEN")}
        />
      }
      actions={
        <Link href="/admin/certificates" className={buttonClassName({ variant: "standard" })}>
          {t("back")}
        </Link>
      }
    >
      <div className="grid gap-4">
        {certificate.published && !hasFile ? (
          <Notice tone="warning">{t("publishedWithoutFile")}</Notice>
        ) : null}

        <Card>
          <CertificateFileField
            certificateId={certificate.id}
            fileUrl={certificate.fileUrl}
            fileType={certificate.fileType}
          />
        </Card>

        <Card>
          <CertificateEditor
            certificate={certificate}
            {...(products === undefined ? {} : { products })}
          />
        </Card>
      </div>
    </PageTemplate>
  );
}

export const dynamic = "force-dynamic";
