import { Module } from "@nestjs/common";

import { PrismaModule } from "../prisma/prisma.module";
import { ThrottlerModule } from "../throttler/throttler.module";
import { AdminTrafficController } from "./admin-traffic.controller";
import { TrafficController } from "./traffic.controller";
import { TrafficService } from "./traffic.service";

/**
 * TrafficModule — sales and visits by traffic source (roadmap NX-20).
 *
 * The public landing counter (`POST /v1/visits`) and the staff report
 * (`GET /v1/admin/analytics/traffic-sources`). The order's own source is
 * written by checkout (`toTrafficAttribution`), not here, so this module has
 * no write path into `order` at all.
 */
@Module({
  imports: [PrismaModule, ThrottlerModule],
  controllers: [TrafficController, AdminTrafficController],
  providers: [TrafficService],
})
export class TrafficModule {}
