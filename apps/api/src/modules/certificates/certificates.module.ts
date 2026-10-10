import { Module } from "@nestjs/common";

import { CLOCK, systemClock } from "../auth/ports/clock.port";
import { CatalogModule } from "../catalog/catalog.module";
import { ThrottlerModule } from "../throttler/throttler.module";
import { AdminCertificatesController } from "./admin-certificates.controller";
import { CertificatesController } from "./certificates.controller";
import { CertificatesService } from "./certificates.service";

/**
 * Certificates of analysis. Imports CatalogModule for its COA file reader
 * (same private bucket, same presigner) and ThrottlerModule for the public
 * routes' guard, which is deliberately not global.
 */
@Module({
  imports: [CatalogModule, ThrottlerModule],
  controllers: [CertificatesController, AdminCertificatesController],
  providers: [CertificatesService, { provide: CLOCK, useValue: systemClock }],
})
export class CertificatesModule {}
