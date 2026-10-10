import {
  Controller,
  Get,
  Header,
  Param,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { idSchema, type PublicCertificate } from "@nexum/contracts";

import { Public } from "../../common/decorators/public.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { THROTTLE_RULES, Throttle } from "../throttler/throttle.decorator";
import { ThrottleGuard } from "../throttler/throttle.guard";
import { CertificatesService } from "./certificates.service";

interface HeaderWriter {
  setHeader(name: string, value: string): void;
}

/**
 * `?download=1` → attachment, else inline. NOT `.strict()`: like the product
 * COA file route, an unrelated cache-busting param must not 400 a document.
 */
const fileQuerySchema = z.object({ download: z.literal("1").optional() });

const FILE_CACHE_CONTROL = "public, max-age=300";

/**
 * The global security headers send `Cross-Origin-Resource-Policy:
 * same-origin`, which makes a browser refuse to DISPLAY these bytes in an
 * <img> on the storefront (nexumlabs.eu is another origin than
 * api.nexumlabs.eu). A CORS `fetch` is exempt, which is why PDF.js worked and
 * the image previews silently did not. `same-site` admits the shop's own
 * hosts and nobody else's.
 */
const DOCUMENT_RESOURCE_POLICY = "same-site";

/**
 * The storefront's "Análisis COA" reads: the published list, and each
 * document's bytes. Public and rate limited like the rest of the catalogue.
 */
@ApiTags("certificates")
@Controller("certificates")
@Public()
@UseGuards(ThrottleGuard)
@Throttle(THROTTLE_RULES.catalogRead)
export class CertificatesController {
  constructor(private readonly certificates: CertificatesService) {}

  @Get()
  @Header("Cache-Control", "public, max-age=60")
  async list(): Promise<{ items: PublicCertificate[] }> {
    return { items: await this.certificates.listPublic() };
  }

  /**
   * The card's preview image (WebP of a PDF's first page, or the image
   * document itself) — what the storefront shows instead of running PDF.js
   * for every card. Same visibility rule and cache window as the file.
   */
  @Get(":id/preview")
  async preview(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Res({ passthrough: true }) response: HeaderWriter,
  ): Promise<StreamableFile> {
    const { bytes, contentType } = await this.certificates.publicPreview(id);
    response.setHeader("Cache-Control", FILE_CACHE_CONTROL);
    response.setHeader("Cross-Origin-Resource-Policy", DOCUMENT_RESOURCE_POLICY);
    return new StreamableFile(bytes, {
      type: contentType,
      disposition: "inline",
      length: bytes.byteLength,
    });
  }

  /**
   * The document AS BYTES — for the card preview (an <img> for images, PDF.js
   * for PDFs), the in-page viewer, and the download button. Served through the
   * API because the bucket is private and its CORS policy is not ours. The
   * Cache-Control is set on success only, so a 404 is never remembered.
   */
  @Get(":id/file")
  async file(
    @Param("id", new ZodValidationPipe(idSchema)) id: string,
    @Query(new ZodValidationPipe(fileQuerySchema)) query: z.infer<typeof fileQuerySchema>,
    @Res({ passthrough: true }) response: HeaderWriter,
  ): Promise<StreamableFile> {
    const { bytes, contentType } = await this.certificates.publicFile(id);
    response.setHeader("Cache-Control", FILE_CACHE_CONTROL);
    response.setHeader("Cross-Origin-Resource-Policy", DOCUMENT_RESOURCE_POLICY);
    const extension = contentType === "application/pdf" ? "pdf" : contentType.split("/")[1] ?? "bin";
    const disposition = query.download === undefined ? "inline" : "attachment";
    return new StreamableFile(bytes, {
      type: contentType,
      // `id` is a validated UUID, so it cannot break out of the quotes.
      disposition: `${disposition}; filename="certificado-${id}.${extension}"`,
      length: bytes.byteLength,
    });
  }
}
