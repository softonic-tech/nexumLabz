import { Module } from "@nestjs/common";
import type { ServerEnv } from "@nexum/config";

import { CLOCK, type Clock, systemClock } from "../auth/ports/clock.port";
import { SERVER_CONFIG } from "../config/config.module";
import { CatalogModule } from "../catalog/catalog.module";
import { ThrottlerModule } from "../throttler/throttler.module";
import { AdminCertificatesController } from "./admin-certificates.controller";
import { CertificatesController } from "./certificates.controller";
import { CertificatesService } from "./certificates.service";
import {
  CERTIFICATE_PREVIEW_RENDERER,
  COA_OBJECT_WRITER,
  PdfjsPreviewRenderer,
  S3CoaObjectWriter,
} from "./certificate-preview";

/**
 * Certificates of analysis. Imports CatalogModule for its COA file reader
 * (same private bucket, same presigner) and ThrottlerModule for the public
 * routes' guard, which is deliberately not global.
 */
@Module({
  imports: [CatalogModule, ThrottlerModule],
  controllers: [CertificatesController, AdminCertificatesController],
  providers: [
    CertificatesService,
    { provide: CLOCK, useValue: systemClock },
    { provide: CERTIFICATE_PREVIEW_RENDERER, useValue: new PdfjsPreviewRenderer() },
    {
      provide: COA_OBJECT_WRITER,
      inject: [SERVER_CONFIG, CLOCK],
      useFactory: (config: ServerEnv, clock: Clock) =>
        new S3CoaObjectWriter(
          {
            endpoint: config.S3_ENDPOINT,
            bucket: config.S3_BUCKET_COA,
            region: "us-east-1",
            accessKeyId: config.S3_ACCESS_KEY_ID,
            secretAccessKey: config.S3_SECRET_ACCESS_KEY,
          },
          clock,
        ),
    },
  ],
})
export class CertificatesModule {}
