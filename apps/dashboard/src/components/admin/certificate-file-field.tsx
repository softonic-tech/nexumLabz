"use client";

import { useId, useRef, useState, type DragEvent } from "react";
import { useTranslations } from "next-intl";
import type { CertificateFileType } from "@nexum/contracts";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Notice } from "@/components/ui/notice";
import { useRouter } from "@/i18n/navigation";
import {
  attachCertificateFileAction,
  createCertificateUploadUrlAction,
} from "@/lib/admin/actions";
import {
  ACCEPTED_CERTIFICATE_TYPES,
  MAX_CERTIFICATE_BYTES,
  uploadCertificateFile,
  type CertificateUploadFailure,
} from "@/lib/admin/upload-certificate-file";

/**
 * The certificate's document — `ProductCoaField`'s step 1, widened to a PDF or
 * an image. A drop zone while there is no file; once there is one, a preview
 * (the image itself, or a file row with "Open" for a PDF) and "Replace".
 * Written IMMEDIATELY: presign → browser PUT → confirm, then `router.refresh()`
 * so `fileUrl` is re-signed for the new file.
 *
 * EXISTING CERTIFICATES ONLY: the object key is derived from the certificate's
 * id, which a certificate being created does not have yet. `certificateId` is
 * undefined on the create page and the section says why.
 *
 * There is no "remove": the API has no route for it. Replace the file, or
 * unpublish or delete the certificate.
 */
export interface CertificateFileFieldProps {
  /** Undefined for a certificate that has not been saved yet. */
  readonly certificateId: string | undefined;
  /** A freshly signed preview URL, or null when no file is attached. */
  readonly fileUrl: string | null;
  readonly fileType: CertificateFileType | null;
}

type Status =
  | { readonly kind: "idle" }
  | { readonly kind: "uploading" }
  | { readonly kind: "uploaded" }
  | { readonly kind: "uploadFailed"; readonly reason: CertificateUploadFailure };

export function CertificateFileField({ certificateId, fileUrl, fileType }: CertificateFileFieldProps) {
  const t = useTranslations("admin.certificates.file");
  const router = useRouter();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [dragging, setDragging] = useState(false);

  const busy = status.kind === "uploading";
  const locked = busy || certificateId === undefined;
  const maxMb = Math.floor(MAX_CERTIFICATE_BYTES / (1024 * 1024));
  const isImage = fileType !== null && fileType !== "application/pdf";

  async function handleFile(file: File | undefined) {
    if (file === undefined || certificateId === undefined) return;

    setStatus({ kind: "uploading" });
    const outcome = await uploadCertificateFile(
      {
        requestUpload: (input) => createCertificateUploadUrlAction(certificateId, input),
        attach: (input) => attachCertificateFileAction(certificateId, input),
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

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    if (locked) return;
    void handleFile(event.dataTransfer.files[0]);
  }

  return (
    <section data-testid="certificate-file-field" aria-labelledby={`${inputId}-title`} className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={`${inputId}-title`} className="m-0 text-base font-semibold text-[var(--label)]">
          {t("title")}
        </h2>
        <Badge
          tone={fileUrl === null ? "neutral" : "success"}
          label={fileUrl === null ? t("statusNoFile") : t("statusFile")}
          density="compact"
        />
      </div>
      <p className="m-0 text-[13px] text-[var(--label-secondary)]">{t("hint")}</p>

      {/* One hidden input serves the drop zone AND "Replace". Cleared after
          each pick so choosing the SAME file again still fires `change`. */}
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={ACCEPTED_CERTIFICATE_TYPES}
        disabled={locked}
        className="sr-only"
        aria-label={t("inputLabel")}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          void handleFile(file);
        }}
      />

      {certificateId === undefined ? (
        <p className="m-0 rounded-[var(--r-control)] bg-[var(--fill-tertiary)] px-3 py-3 text-[13px] text-[var(--label-secondary)]">
          {t("afterSave")}
        </p>
      ) : fileUrl !== null ? (
        <div className="grid gap-3">
          {isImage ? (
            <a href={fileUrl} target="_blank" rel="noreferrer" className="block w-fit">
              {/* A signed, short-lived URL from the private bucket — next/image
                  would try to optimise (and cache) it, which it must not. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={fileUrl}
                alt={t("previewAlt")}
                className="max-h-80 max-w-full rounded-[var(--r-control)] border border-[var(--separator)] object-contain"
              />
            </a>
          ) : null}
          <div className="flex flex-wrap items-center gap-3 rounded-[var(--r-control)] border border-[var(--separator)] px-3 py-2.5">
            <span className="grid size-9 place-items-center rounded-[var(--r-control)] bg-[var(--fill-tertiary)] text-[var(--accent)]">
              <Icon name="file-text" size={18} />
            </span>
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="text-[13px] font-medium text-[var(--label)]">
                {isImage ? t("imageName") : t("pdfName")}
              </span>
              <span className="text-[11px] text-[var(--label-secondary)]">{t("fileMeta")}</span>
            </span>
            <span className="flex flex-wrap items-center gap-2">
              <a
                href={fileUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--accent)]"
              >
                <Icon name="eye" size={14} />
                {t("open")}
              </a>
              <Button
                variant="standard"
                size="compact"
                disabled={locked}
                pending={busy}
                pendingLabel={t("uploading")}
                onClick={() => inputRef.current?.click()}
              >
                {t("replace")}
              </Button>
            </span>
          </div>
        </div>
      ) : (
        <label
          htmlFor={inputId}
          onDragOver={(event) => {
            event.preventDefault();
            if (!locked) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`grid cursor-pointer justify-items-center gap-1.5 rounded-[var(--r-control)] border border-dashed px-4 py-6 text-center transition-colors ${
            dragging
              ? "border-[var(--accent)] bg-[var(--fill-tertiary)]"
              : "border-[var(--separator)] hover:border-[var(--accent)]"
          }${locked ? " cursor-not-allowed opacity-60" : ""}`}
        >
          <Icon name="file-text" size={22} className="text-[var(--label-secondary)]" />
          <span className="text-[13px] font-medium text-[var(--label)]">
            {busy ? t("uploading") : t("dropTitle")}
          </span>
          <span className="text-[11px] text-[var(--label-secondary)]">{t("dropHint", { maxMb })}</span>
        </label>
      )}

      {status.kind === "uploaded" && <Notice tone="success">{t("uploadSuccess")}</Notice>}
      {status.kind === "uploadFailed" && (
        <Notice tone="danger">{t(`uploadError.${status.reason}`)}</Notice>
      )}
    </section>
  );
}
