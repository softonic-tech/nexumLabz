import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import {
  attachCertificateFileSchema,
  certificateUploadUrlRequestSchema,
  createCertificateSchema,
  idSchema,
  updateCertificateSchema,
  type AdminCertificate,
  type AttachCertificateFile,
  type CertificateUploadUrlRequest,
  type CertificateUploadUrlResponse,
  type CreateCertificate,
  type UpdateCertificate,
} from "@nexum/contracts";

import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { Roles } from "../auth/guards/roles.guard";
import { CertificatesService } from "./certificates.service";

/** The dashboard's Certificados section. Staff only. */
@ApiTags("admin")
@Controller("admin/certificates")
@Roles("STAFF", "ADMIN")
export class AdminCertificatesController {
  constructor(private readonly certificates: CertificatesService) {}

  @Get()
  async list(): Promise<{ items: AdminCertificate[] }> {
    return { items: await this.certificates.listAdmin() };
  }

  @Get(":id")
  async get(@Param("id", new ZodValidationPipe(idSchema)) id: string): Promise<AdminCertificate> {
    return this.certificates.getAdmin(id);
  }

  @Post()
  async create(
    @Body(new ZodValidationPipe(createCertificateSchema)) body: CreateCertificate,
  ): Promise<AdminCertificate> {
    return this.certificates.create(body);
  }

  @Patch(":id")
  async update(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(updateCertificateSchema)) body: UpdateCertificate,
  ): Promise<AdminCertificate> {
    return this.certificates.update(id, body);
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param("id", new ZodValidationPipe(idSchema)) id: string): Promise<void> {
    await this.certificates.delete(id);
  }

  /** 200, not 201: a capability is issued, nothing is created yet. */
  @Post(":id/file/upload-url")
  @HttpCode(HttpStatus.OK)
  async uploadUrl(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(certificateUploadUrlRequestSchema)) body: CertificateUploadUrlRequest,
  ): Promise<CertificateUploadUrlResponse> {
    return this.certificates.createUploadUrl(id, body);
  }

  @Post(":id/file")
  @HttpCode(HttpStatus.OK)
  async attachFile(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Body(new ZodValidationPipe(attachCertificateFileSchema)) body: AttachCertificateFile,
  ): Promise<AdminCertificate> {
    return this.certificates.attachFile(id, body);
  }
}
