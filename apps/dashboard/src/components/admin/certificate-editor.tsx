"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { AdminCertificate } from "@nexum/contracts";

import { useRouter } from "@/i18n/navigation";
import { createCertificateAction, updateCertificateAction } from "@/lib/admin/actions";

import { actionErrorKey } from "./affiliate-editor";
import { CertificateDeleteButton } from "./certificate-delete-button";
import { CertificateForm, type CertificateProductOption } from "./certificate-form";

export interface CertificateEditorProps {
  /** Absent when creating. */
  readonly certificate?: AdminCertificate;
  /** Undefined when the product list could not be loaded — see `CertificateForm`. */
  readonly products?: readonly CertificateProductOption[];
}

const LIST_HREF = "/admin/certificates";

/**
 * The client boundary around the certificate form. Mirrors `affiliate-editor.tsx`:
 * pages stay server components, and an API failure is rendered through the
 * shared TOTAL `ErrorCode` → copy map (`actionErrorKey`), never the server's
 * English. A create lands on the edit page, which is where the document is
 * uploaded (its object key needs the certificate's id).
 */
export function CertificateEditor({ certificate, products }: CertificateEditorProps) {
  const t = useTranslations("admin.certificates");
  const router = useRouter();
  const [error, setError] = useState<string | undefined>(undefined);

  return (
    <CertificateForm
      {...(certificate === undefined ? {} : { certificate })}
      {...(products === undefined ? {} : { products })}
      formError={error}
      cancelHref={LIST_HREF}
      {...(certificate === undefined
        ? {}
        : {
            dangerAction: (
              <CertificateDeleteButton
                certificateId={certificate.id}
                sample={certificate.sample}
                redirectTo={LIST_HREF}
              />
            ),
          })}
      onSubmit={async (submitted) => {
        setError(undefined);

        if (submitted.mode === "create") {
          const created = await createCertificateAction(submitted.value);
          if (!created.ok) {
            setError(t(actionErrorKey(created.code)));
            return;
          }
          router.push(`${LIST_HREF}/${created.data.id}`);
          return;
        }

        if (certificate === undefined) return;

        const updated = await updateCertificateAction(certificate.id, submitted.value);
        if (!updated.ok) {
          setError(t(actionErrorKey(updated.code)));
          return;
        }
        router.refresh();
      }}
    />
  );
}
