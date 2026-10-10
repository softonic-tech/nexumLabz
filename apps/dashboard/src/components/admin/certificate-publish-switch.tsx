"use client";

import { useTranslations } from "next-intl";

import { Switch } from "@/components/ui/toggle";
import { useRouter } from "@/i18n/navigation";
import { setCertificatePublishedAction } from "@/lib/admin/actions";

/**
 * Publish / unpublish a certificate in one flip, from the list.
 * `blog-publish-switch.tsx`'s shape: `Switch` shows the new position at once
 * and reverts and announces a failure, so this only has to REJECT on failure.
 * A published certificate without a file still shows nothing in the shop —
 * the list's file column says so.
 */
export interface CertificatePublishSwitchProps {
  readonly certificateId: string;
  readonly published: boolean;
  /** The sample, so the switch's accessible name says WHICH certificate. */
  readonly sample: string;
  readonly labelHidden?: boolean;
}

export function CertificatePublishSwitch({
  certificateId,
  published,
  sample,
  labelHidden = false,
}: CertificatePublishSwitchProps) {
  const t = useTranslations("admin.certificates");
  const router = useRouter();

  return (
    <Switch
      label={t("publishSwitch", { sample })}
      checked={published}
      labelHidden={labelHidden}
      errorMessage={t("publishFailed")}
      onChange={async (checked) => {
        const result = await setCertificatePublishedAction(certificateId, checked);
        if (!result.ok) throw new Error(result.message);
        router.refresh();
      }}
    />
  );
}
