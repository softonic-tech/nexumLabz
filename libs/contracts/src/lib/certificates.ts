import { z } from "zod";

import { idSchema, isoDateTimeSchema, localeSchema, slugSchema } from "./common";

/**
 * Certificates of analysis — the storefront's "Análisis COA" page, managed by
 * staff from the dashboard's Certificados section.
 *
 * A certificate is its OWN record (one per tested lot), optionally linked to
 * the product it covers; several lots of one product are several rows. The
 * document is a PDF or an image (the laboratory's report as JPG/PNG/WebP),
 * stored in the PRIVATE COA bucket and served through the API, never by a
 * public URL. Nothing is public until a file is attached AND `published` is on.
 */

export const certificateFileTypeSchema = z.enum([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
]);

export type CertificateFileType = z.infer<typeof certificateFileTypeSchema>;

export const CERTIFICATE_FILE_MAX_BYTES = 10 * 1024 * 1024;

/** The laboratory's own verification page. https only: it is rendered as a link. */
const verificationUrlSchema = z
  .string()
  .trim()
  .url()
  .max(512)
  .refine((value) => value.startsWith("https://"), { message: "Must be an https URL" });

const certificateFields = {
  productId: idSchema.nullable(),
  /** As printed on the report, e.g. "BPC-157 10 mg". */
  sample: z.string().trim().min(1).max(120),
  lotCode: z.string().trim().min(1).max(64).nullable(),
  purityPercent: z.number().min(0).max(100).nullable(),
  laboratory: z.string().trim().min(1).max(80).nullable(),
  verificationKey: z.string().trim().min(1).max(64).nullable(),
  verificationUrl: verificationUrlSchema.nullable(),
  published: z.boolean(),
  /** Ascending; ties fall back to newest first. */
  sortOrder: z.number().int().min(0).max(100_000),
};

/** The staff view. `fileUrl` is a short-lived signed URL for the dashboard preview. */
export const adminCertificateSchema = z
  .object({
    id: idSchema,
    ...certificateFields,
    fileType: certificateFileTypeSchema.nullable(),
    fileUrl: z.string().url().nullable(),
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  })
  .strict();

export type AdminCertificate = z.infer<typeof adminCertificateSchema>;

export const adminCertificateListSchema = z
  .object({ items: z.array(adminCertificateSchema) })
  .strict();

/** Create: only `sample` is required; everything else defaults off/empty. */
export const createCertificateSchema = z
  .object({
    sample: certificateFields.sample,
    productId: certificateFields.productId.optional(),
    lotCode: certificateFields.lotCode.optional(),
    purityPercent: certificateFields.purityPercent.optional(),
    laboratory: certificateFields.laboratory.optional(),
    verificationKey: certificateFields.verificationKey.optional(),
    verificationUrl: certificateFields.verificationUrl.optional(),
    published: certificateFields.published.optional(),
    sortOrder: certificateFields.sortOrder.optional(),
  })
  .strict();

export type CreateCertificate = z.infer<typeof createCertificateSchema>;

/** Update: every field optional; `null` clears a nullable one. */
export const updateCertificateSchema = createCertificateSchema.partial().strict();

export type UpdateCertificate = z.infer<typeof updateCertificateSchema>;

export const certificateUploadUrlRequestSchema = z
  .object({
    contentType: certificateFileTypeSchema,
    sizeBytes: z.number().int().positive().max(CERTIFICATE_FILE_MAX_BYTES),
  })
  .strict();

export type CertificateUploadUrlRequest = z.infer<typeof certificateUploadUrlRequestSchema>;

export const certificateUploadUrlResponseSchema = z
  .object({
    uploadUrl: z.string().url(),
    objectKey: z.string().min(1),
    expiresInSeconds: z.number().int().positive(),
  })
  .strict();

export type CertificateUploadUrlResponse = z.infer<typeof certificateUploadUrlResponseSchema>;

export const attachCertificateFileSchema = z
  .object({
    objectKey: z.string().min(1).max(512),
    contentType: certificateFileTypeSchema,
  })
  .strict();

export type AttachCertificateFile = z.infer<typeof attachCertificateFileSchema>;

/**
 * The shopper's view: a published certificate WITH a file. The document is
 * read through `GET /v1/certificates/:id/file` (inline, or `?download=1`).
 * `product` carries every locale's name so the storefront resolves it with
 * its usual fallback chain.
 */
export const publicCertificateSchema = z
  .object({
    id: idSchema,
    sample: certificateFields.sample,
    lotCode: certificateFields.lotCode,
    purityPercent: certificateFields.purityPercent,
    laboratory: certificateFields.laboratory,
    verificationKey: certificateFields.verificationKey,
    verificationUrl: certificateFields.verificationUrl,
    fileType: certificateFileTypeSchema,
    product: z
      .object({
        slug: slugSchema,
        translations: z.array(z.object({ locale: localeSchema, name: z.string() }).strict()),
      })
      .strict()
      .nullable(),
  })
  .strict();

export type PublicCertificate = z.infer<typeof publicCertificateSchema>;

export const publicCertificateListSchema = z
  .object({ items: z.array(publicCertificateSchema) })
  .strict();
