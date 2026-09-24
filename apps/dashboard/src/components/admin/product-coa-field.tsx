"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/lib/admin/actions";
import {
  ACCEPTED_COA_TYPE,
  MAX_COA_BYTES,
  uploadCoaPdf,
  type CoaUploadFailure,
} from "@/lib/admin/upload-batch-coa";

/**
 * The PRODUCT's certificate of analysis: one PDF per product, uploaded,
 * replaced, viewed and removed here.
 *
 * THE FILE AND ITS VISIBILITY ARE TWO DIFFERENT THINGS, on purpose. This
 * control writes the file immediately (the presign → PUT → confirm dance a
 * lot's certificate uses, against `POST /v1/admin/products/:id/coa/...`).
 * Whether the SHOP shows it is the form's own "Mostrar certificado de
 * análisis" checkbox, saved with the rest of the product — some certificates
 * are uploaded before they are ready to publish, and an upload alone must
 * never put one in front of a shopper.
 *
 * EXISTING PRODUCTS ONLY, like every other post-save upload: the object key is
 * derived from the product id, which a product being created does not have
 * yet. `product-editor.tsx` only constructs `uploads` for a stored product.
 *
 * "View" follows `coaUrl`, a signed URL the API mints fresh on every admin read
 * of the product — and `router.refresh()` after each change re-reads it — so
 * the link always points at the current file and is never a stale signature.
 */
export interface ProductCoaUploads {
  readonly productId: string;
  readonly onRequestUpload: (
    productId: string,
    input: { sizeBytes: number },
  ) => Promise<ActionResult<{ uploadUrl: string; objectKey: string }>>;
  readonly onAttach: (
    productId: string,
    input: { objectKey: string },
  ) => Promise<ActionResult<unknown>>;
  readonly onRemove: (productId: string) => Promise<ActionResult<unknown>>;
}

interface ProductCoaFieldProps {
  readonly uploads: ProductCoaUploads;
  /** A freshly signed URL for the current file, or null when none is uploaded. */
  readonly coaUrl: string | null;
  readonly disabled?: boolean;
}

type Status =
  | { readonly kind: "idle" }
  | { readonly kind: "uploading" }
  | { readonly kind: "uploaded" }
  | { readonly kind: "uploadFailed"; readonly reason: CoaUploadFailure }
  | { readonly kind: "removing" }
  | { readonly kind: "removed" }
  | { readonly kind: "removeFailed" };

export function ProductCoaField({ uploads, coaUrl, disabled = false }: ProductCoaFieldProps) {
  const t = useTranslations("admin.productCoa");
  const router = useRouter();
  const inputId = useId();
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  const busy = status.kind === "uploading" || status.kind === "removing";
  const hasFile = coaUrl !== null;

  async function handleFile(file: File | undefined) {
    if (file === undefined) return;

    setStatus({ kind: "uploading" });
    const outcome = await uploadCoaPdf(
      {
        requestUpload: (sizeBytes) => uploads.onRequestUpload(uploads.productId, { sizeBytes }),
        attach: (objectKey) => uploads.onAttach(uploads.productId, { objectKey }),
      },
      file,
    );

    if (!outcome.ok) {
      setStatus({ kind: "uploadFailed", reason: outcome.reason });
      return;
    }
    setStatus({ kind: "uploaded" });
    router.refresh();
  }

  async function handleRemove() {
    setStatus({ kind: "removing" });
    const result = await uploads.onRemove(uploads.productId);
    if (!result.ok) {
      setStatus({ kind: "removeFailed" });
      return;
    }
    setStatus({ kind: "removed" });
    router.refresh();
  }

  return (
    <div data-testid="product-coa-field" className="grid gap-2">
      {hasFile ? (
        <div className="flex flex-wrap items-center gap-3">
          <a
            href={coaUrl}
            target="_blank"
            rel="noreferrer"
            className="text-[13px] font-medium text-[var(--accent)] underline"
          >
            {t("viewCurrent")}
          </a>
          <Button
            variant="standard"
            size="compact"
            disabled={disabled || busy}
            pending={status.kind === "removing"}
            pendingLabel={t("removing")}
            onClick={() => void handleRemove()}
          >
            {t("remove")}
          </Button>
        </div>
      ) : (
        <p className="m-0 text-[13px] text-[var(--label-secondary)]">{t("none")}</p>
      )}

      <label
        htmlFor={inputId}
        className="grid gap-1 text-[13px] font-medium text-[var(--label-secondary)]"
      >
        {hasFile ? t("replaceLabel") : t("uploadLabel")}
      </label>
      <input
        id={inputId}
        type="file"
        accept={ACCEPTED_COA_TYPE}
        disabled={disabled || busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Cleared so choosing the SAME file again (after a failure) still
          // fires `change`.
          event.target.value = "";
          void handleFile(file);
        }}
        className="text-[13px]"
      />
      <p className="m-0 text-[11px] text-[var(--label-secondary)]">
        {t("sizeHint", { maxMb: Math.floor(MAX_COA_BYTES / (1024 * 1024)) })}
      </p>

      {status.kind === "uploading" && <Notice tone="progress">{t("uploading")}</Notice>}
      {status.kind === "uploaded" && <Notice tone="success">{t("uploadSuccess")}</Notice>}
      {status.kind === "uploadFailed" && (
        <Notice tone="danger">{t(`uploadError.${status.reason}`)}</Notice>
      )}
      {status.kind === "removed" && <Notice tone="success">{t("removed")}</Notice>}
      {status.kind === "removeFailed" && <Notice tone="danger">{t("removeFailed")}</Notice>}
    </div>
  );
}
