"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { ConfirmActionError, ConfirmAlert } from "@/components/ui/confirm";
import { useRouter } from "@/i18n/navigation";
import { deleteCertificateAction } from "@/lib/admin/actions";

import { actionErrorKey } from "./affiliate-editor";

/**
 * Delete a certificate, behind a confirmation that NAMES it — the list row and
 * the edit page's footer both use it. `blog-delete-button.tsx`'s shape: a
 * `ConfirmAlert` whose `item` line says which certificate, not a type-to-confirm
 * dialog — a sample name like "BPC-157 10 mg" is no phrase to make anyone type.
 *
 * `redirectTo` is for the edit page, whose route stops existing on success.
 */
export interface CertificateDeleteButtonProps {
  readonly certificateId: string;
  readonly sample: string;
  readonly redirectTo?: string;
}

export function CertificateDeleteButton({
  certificateId,
  sample,
  redirectTo,
}: CertificateDeleteButtonProps) {
  const t = useTranslations("admin.certificates");
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button type="button" variant="standard" size="compact" onClick={() => setOpen(true)}>
        {t("delete.trigger")}
      </Button>
      <ConfirmAlert
        open={open}
        onClose={() => setOpen(false)}
        title={t("delete.title")}
        item={sample}
        consequence={t("delete.body")}
        confirmLabel={t("delete.confirm")}
        cancelLabel={t("delete.cancel")}
        busyLabel={t("delete.busy")}
        fallbackError={t("delete.fallback")}
        density="compact"
        onConfirm={async () => {
          const result = await deleteCertificateAction(certificateId);
          if (!result.ok) throw new ConfirmActionError(t(actionErrorKey(result.code)));
          if (redirectTo !== undefined) router.push(redirectTo);
          router.refresh();
        }}
      />
    </>
  );
}
