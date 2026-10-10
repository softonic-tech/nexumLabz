import { getTranslations } from "next-intl/server";

import { CertificateEditor } from "@/components/admin/certificate-editor";
import { CertificateFileField } from "@/components/admin/certificate-file-field";
import { PageTemplate } from "@/components/shell/page-template";
import { buttonClassName } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { loadCertificateProductOptions } from "@/lib/admin/certificate-products";
import { createAdminHttp } from "@/lib/admin/http-adapter";
import { asLocale } from "@/lib/admin/inventory-display";
import { createServerApiClient } from "@/lib/api/client";

/**
 * Create a certificate. The document cannot be uploaded yet — its object key
 * needs the certificate's id — so the file section renders its "save first"
 * line, and the create lands on the edit page where the upload lives.
 */
export default async function NewCertificatePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const t = await getTranslations("admin.certificates");
  const http = createAdminHttp(await createServerApiClient());
  const products = await loadCertificateProductOptions(http, asLocale(rawLocale));

  return (
    <PageTemplate
      title={t("newTitle")}
      description={t("newDescription")}
      width="admin"
      actions={
        <Link href="/admin/certificates" className={buttonClassName({ variant: "standard" })}>
          {t("back")}
        </Link>
      }
    >
      <div className="grid gap-4">
        <Card>
          <CertificateEditor {...(products === undefined ? {} : { products })} />
        </Card>
        <Card>
          <CertificateFileField certificateId={undefined} fileUrl={null} fileType={null} />
        </Card>
      </div>
    </PageTemplate>
  );
}

export const dynamic = "force-dynamic";
