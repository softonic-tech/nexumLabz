import { randomBytes } from "node:crypto";
import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@nexum/db";
import type { ServerEnv } from "@nexum/config";
import {
  certificateFileTypeSchema,
  localeSchema,
  type AdminCertificate,
  type AttachCertificateFile,
  type CertificateFileType,
  type CertificateUploadUrlRequest,
  type CertificateUploadUrlResponse,
  type CreateCertificate,
  type PublicCertificate,
  type UpdateCertificate,
} from "@nexum/contracts";

import { PrismaService } from "../prisma/prisma.service";
import { SERVER_CONFIG } from "../config/config.module";
import { CLOCK, type Clock } from "../auth/ports/clock.port";
import { COA_FILE_READER, type CoaFileReader } from "../catalog/coa-file.reader";
import { presignGetUrl, presignPutUrl } from "../media/s3-presigner";
import {
  CERTIFICATE_PREVIEW_RENDERER,
  COA_OBJECT_WRITER,
  PREVIEW_CONTENT_TYPE,
  type CertificatePreviewRenderer,
  type CoaObjectWriter,
} from "./certificate-preview";

const S3_REGION = "us-east-1";
const UPLOAD_URL_TTL_SECONDS = 600;
/** Long enough for an admin form left open; the dashboard re-reads on load. */
const PREVIEW_URL_TTL_SECONDS = 3600;

const EXTENSION: Readonly<Record<CertificateFileType, string>> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

type CertificateConfig = Pick<
  ServerEnv,
  "S3_ENDPOINT" | "S3_BUCKET_COA" | "S3_ACCESS_KEY_ID" | "S3_SECRET_ACCESS_KEY"
>;

const PUBLIC_INCLUDE = {
  product: {
    select: {
      slug: true,
      deletedAt: true,
      translations: { select: { locale: true, name: true } },
    },
  },
} as const;

type CertificateRow = Prisma.CertificateGetPayload<Record<string, never>>;
type PublicRow = Prisma.CertificateGetPayload<{ include: typeof PUBLIC_INCLUDE }>;

/**
 * Certificates of analysis — staff CRUD for the dashboard's Certificados
 * section and the public reads behind the storefront's "Análisis COA" page.
 *
 * The file follows the same two-step upload as a product's COA (presigned PUT
 * straight to the PRIVATE COA bucket, then confirm), but accepts images as
 * well as PDFs, and the key — `coa/certificates/{id}/{stamp}.{ext}` — is
 * chosen here and re-checked on attach, so one certificate can never be
 * pointed at another's object (or a product's, or a label). A replaced file's
 * object is left in the bucket, as every other COA object is.
 *
 * No storefront revalidation is enqueued: the /coa page is ISR with a 60 s
 * window, which is the freshness staff asked for.
 */
@Injectable()
export class CertificatesService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(SERVER_CONFIG) private readonly config: CertificateConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(COA_FILE_READER) private readonly files: CoaFileReader,
    @Inject(CERTIFICATE_PREVIEW_RENDERER) private readonly previews: CertificatePreviewRenderer,
    @Inject(COA_OBJECT_WRITER) private readonly writer: CoaObjectWriter,
  ) {}

  async listAdmin(): Promise<AdminCertificate[]> {
    const rows = await this.prisma.certificate.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
    });
    return rows.map((row) => this.toAdmin(row));
  }

  async getAdmin(id: string): Promise<AdminCertificate> {
    return this.toAdmin(await this.findOrThrow(id));
  }

  async create(input: CreateCertificate): Promise<AdminCertificate> {
    await this.assertProduct(input.productId);
    const row = await this.prisma.certificate.create({
      data: { sample: input.sample, ...optionalFields(input) },
    });
    return this.toAdmin(row);
  }

  async update(id: string, input: UpdateCertificate): Promise<AdminCertificate> {
    await this.findOrThrow(id);
    await this.assertProduct(input.productId);
    const row = await this.prisma.certificate.update({
      where: { id },
      data: { ...(input.sample === undefined ? {} : { sample: input.sample }), ...optionalFields(input) },
    });
    return this.toAdmin(row);
  }

  async delete(id: string): Promise<void> {
    const result = await this.prisma.certificate.deleteMany({ where: { id } });
    if (result.count === 0) throw new NotFoundException("Certificate not found");
  }

  async createUploadUrl(
    id: string,
    input: CertificateUploadUrlRequest,
  ): Promise<CertificateUploadUrlResponse> {
    await this.findOrThrow(id);
    // Bounded by the request schema; a presigned PUT carries no length.
    void input.sizeBytes;

    const now = this.clock.now();
    const stamp = now.toISOString().replace(/[:.]/g, "-");
    const objectKey = `coa/certificates/${id}/${stamp}-${randomBytes(8).toString("hex")}.${EXTENSION[input.contentType]}`;
    const uploadUrl = presignPutUrl({
      endpoint: this.config.S3_ENDPOINT,
      bucket: this.config.S3_BUCKET_COA,
      objectKey,
      region: S3_REGION,
      accessKeyId: this.config.S3_ACCESS_KEY_ID,
      secretAccessKey: this.config.S3_SECRET_ACCESS_KEY,
      expiresInSeconds: UPLOAD_URL_TTL_SECONDS,
      now,
    });
    return { uploadUrl, objectKey, expiresInSeconds: UPLOAD_URL_TTL_SECONDS };
  }

  /**
   * Record a succeeded upload. REFUSES a key this certificate was not issued,
   * or one whose extension disagrees with the declared type: the stored type
   * is what the file route serves the bytes as.
   */
  async attachFile(id: string, input: AttachCertificateFile): Promise<AdminCertificate> {
    const prefix = `coa/certificates/${id}/`;
    const tail = input.objectKey.startsWith(prefix) ? input.objectKey.slice(prefix.length) : "";
    const expected = new RegExp(`^[0-9A-Za-z-]+\\.${EXTENSION[input.contentType]}$`);
    if (!expected.test(tail)) {
      throw new BadRequestException(
        "This object key was not issued for this certificate — request a fresh upload URL",
      );
    }
    await this.findOrThrow(id);
    const row = await this.prisma.certificate.update({
      where: { id },
      // The old preview belongs to the old file; the next preview request
      // renders the new one.
      data: { fileObjectKey: input.objectKey, fileContentType: input.contentType, previewObjectKey: null },
    });
    return this.toAdmin(row);
  }

  /** Published certificates that have a document, in the staff's order. */
  async listPublic(): Promise<PublicCertificate[]> {
    const rows = await this.prisma.certificate.findMany({
      where: { published: true, fileObjectKey: { not: null }, fileContentType: { not: null } },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      include: PUBLIC_INCLUDE,
    });
    return rows.flatMap((row) => {
      const view = toPublic(row);
      return view === null ? [] : [view];
    });
  }

  /** The document's bytes, under exactly the visibility rule `listPublic` applies. */
  async publicFile(id: string): Promise<{ bytes: Uint8Array; contentType: CertificateFileType }> {
    const row = await this.prisma.certificate.findFirst({
      where: { id, published: true },
      select: { fileObjectKey: true, fileContentType: true },
    });
    const contentType = certificateFileTypeSchema.safeParse(row?.fileContentType);
    if (row === null || row.fileObjectKey === null || !contentType.success) {
      throw new NotFoundException("Certificate not found");
    }
    return { bytes: await this.files.read(row.fileObjectKey), contentType: contentType.data };
  }

  /**
   * The card's preview image, under the same visibility rule as the file. An
   * image document IS its own preview. A PDF's first page is rendered to WebP
   * on the first request, stored, and recorded — guarded on the file key, so
   * a file replaced meanwhile never gets the old document's preview. Two
   * concurrent first requests both render; the loser's object is orphaned,
   * which every other COA object already tolerates.
   */
  async publicPreview(id: string): Promise<{ bytes: Uint8Array; contentType: string }> {
    const row = await this.prisma.certificate.findFirst({
      where: { id, published: true },
      select: { fileObjectKey: true, fileContentType: true, previewObjectKey: true },
    });
    const fileType = certificateFileTypeSchema.safeParse(row?.fileContentType);
    if (row === null || row.fileObjectKey === null || !fileType.success) {
      throw new NotFoundException("Certificate not found");
    }
    if (fileType.data !== "application/pdf") {
      return { bytes: await this.files.read(row.fileObjectKey), contentType: fileType.data };
    }
    if (row.previewObjectKey !== null) {
      return { bytes: await this.files.read(row.previewObjectKey), contentType: PREVIEW_CONTENT_TYPE };
    }

    const bytes = await this.previews.render(await this.files.read(row.fileObjectKey));
    const stamp = this.clock.now().toISOString().replace(/[:.]/g, "-");
    const previewKey = `coa/certificates/${id}/preview-${stamp}-${randomBytes(4).toString("hex")}.webp`;
    await this.writer.put(previewKey, bytes, PREVIEW_CONTENT_TYPE);
    await this.prisma.certificate.updateMany({
      where: { id, fileObjectKey: row.fileObjectKey },
      data: { previewObjectKey: previewKey },
    });
    return { bytes, contentType: PREVIEW_CONTENT_TYPE };
  }

  private async findOrThrow(id: string): Promise<CertificateRow> {
    const row = await this.prisma.certificate.findUnique({ where: { id } });
    if (row === null) throw new NotFoundException("Certificate not found");
    return row;
  }

  private async assertProduct(productId: string | null | undefined): Promise<void> {
    if (productId === undefined || productId === null) return;
    const product = await this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: { id: true },
    });
    if (product === null) throw new BadRequestException("Unknown product");
  }

  private toAdmin(row: CertificateRow): AdminCertificate {
    const fileType = certificateFileTypeSchema.safeParse(row.fileContentType);
    return {
      id: row.id,
      productId: row.productId,
      sample: row.sample,
      lotCode: row.lotCode,
      purityPercent: row.purityPercent === null ? null : row.purityPercent.toNumber(),
      laboratory: row.laboratory,
      verificationKey: row.verificationKey,
      verificationUrl: row.verificationUrl,
      published: row.published,
      sortOrder: row.sortOrder,
      fileType: fileType.success ? fileType.data : null,
      fileUrl:
        row.fileObjectKey === null
          ? null
          : presignGetUrl({
              endpoint: this.config.S3_ENDPOINT,
              bucket: this.config.S3_BUCKET_COA,
              objectKey: row.fileObjectKey,
              region: S3_REGION,
              accessKeyId: this.config.S3_ACCESS_KEY_ID,
              secretAccessKey: this.config.S3_SECRET_ACCESS_KEY,
              expiresInSeconds: PREVIEW_URL_TTL_SECONDS,
              now: this.clock.now(),
            }),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}

interface OptionalFields {
  productId?: string | null;
  lotCode?: string | null;
  purityPercent?: number | null;
  laboratory?: string | null;
  verificationKey?: string | null;
  verificationUrl?: string | null;
  published?: boolean;
  sortOrder?: number;
}

/** Only the optional fields the caller SENT: an omitted field is untouched. */
function optionalFields(input: UpdateCertificate): OptionalFields {
  const data: OptionalFields = {};
  if (input.productId !== undefined) data.productId = input.productId;
  if (input.lotCode !== undefined) data.lotCode = input.lotCode;
  if (input.purityPercent !== undefined) data.purityPercent = input.purityPercent;
  if (input.laboratory !== undefined) data.laboratory = input.laboratory;
  if (input.verificationKey !== undefined) data.verificationKey = input.verificationKey;
  if (input.verificationUrl !== undefined) data.verificationUrl = input.verificationUrl;
  if (input.published !== undefined) data.published = input.published;
  if (input.sortOrder !== undefined) data.sortOrder = input.sortOrder;
  return data;
}

function toPublic(row: PublicRow): PublicCertificate | null {
  const fileType = certificateFileTypeSchema.safeParse(row.fileContentType);
  if (!fileType.success) return null;
  const product =
    row.product === null || row.product.deletedAt !== null
      ? null
      : {
          slug: row.product.slug,
          translations: row.product.translations.flatMap((translation) => {
            const locale = localeSchema.safeParse(translation.locale);
            return locale.success ? [{ locale: locale.data, name: translation.name }] : [];
          }),
        };
  return {
    id: row.id,
    sample: row.sample,
    lotCode: row.lotCode,
    purityPercent: row.purityPercent === null ? null : row.purityPercent.toNumber(),
    laboratory: row.laboratory,
    verificationKey: row.verificationKey,
    verificationUrl: row.verificationUrl,
    fileType: fileType.data,
    product,
  };
}
