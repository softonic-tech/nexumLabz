import {
  CERTIFICATE_FILE_MAX_BYTES,
  certificateFileTypeSchema,
  type CertificateFileType,
} from "@nexum/contracts";

import type { ActionResult } from "./actions";

/**
 * The certificate document upload — presign, browser PUT, confirm. The same
 * three steps and the same ordering rule as `uploadCoaPdf` (bytes stored
 * BEFORE the key is recorded), widened from "PDF only" to the four types the
 * contract accepts: a laboratory report arrives as a PDF or as an image.
 *
 * The content type travels with BOTH the presign and the attach, because the
 * API records it (`fileType`) and the storefront decides between an `<img>`
 * and the PDF viewer from it.
 */

export const MAX_CERTIFICATE_BYTES = CERTIFICATE_FILE_MAX_BYTES;

/** For the file input's `accept` attribute. */
export const ACCEPTED_CERTIFICATE_TYPES = certificateFileTypeSchema.options.join(",");

export type CertificateUploadFailure =
  | "tooLarge"
  | "unsupportedType"
  | "signFailed"
  | "uploadFailed"
  | "attachFailed";

export type CertificateUploadOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: CertificateUploadFailure };

export interface CertificateUploadDeps {
  readonly requestUpload: (input: {
    contentType: CertificateFileType;
    sizeBytes: number;
  }) => Promise<ActionResult<{ uploadUrl: string; objectKey: string }>>;
  readonly attach: (input: {
    objectKey: string;
    contentType: CertificateFileType;
  }) => Promise<ActionResult<unknown>>;
}

export async function uploadCertificateFile(
  deps: CertificateUploadDeps,
  file: File,
): Promise<CertificateUploadOutcome> {
  if (file.size > MAX_CERTIFICATE_BYTES) {
    return { ok: false, reason: "tooLarge" };
  }

  const type = certificateFileTypeSchema.safeParse(file.type);
  if (!type.success) {
    return { ok: false, reason: "unsupportedType" };
  }
  const contentType = type.data;

  const signed = await deps.requestUpload({ contentType, sizeBytes: file.size });
  if (!signed.ok) {
    return { ok: false, reason: "signFailed" };
  }

  // No bearer: the signed URL carries its own authority, and the admin token
  // must never reach the browser's network tab.
  const stored = await fetch(signed.data.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: file,
  });
  if (!stored.ok) {
    return { ok: false, reason: "uploadFailed" };
  }

  const attached = await deps.attach({ objectKey: signed.data.objectKey, contentType });
  return attached.ok ? { ok: true } : { ok: false, reason: "attachFailed" };
}
