import { Controller, Get, Query } from "@nestjs/common";
import type { TrafficSourceReport } from "@nexum/contracts";

import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { Roles } from "../auth/guards/roles.guard";
import { metricsWindowQuerySchema } from "../admin/admin.dto";
import { TrafficService } from "./traffic.service";

/**
 * `GET /v1/admin/analytics/traffic-sources?from&to&currency` — sales and visits
 * per traffic source over a window (NX-20).
 *
 * STAFF as well as ADMIN, like every other read-only report (see
 * `AdminMetricsController`). The window is the SAME schema the metrics
 * endpoints use — defaults, ordering and the 366-day cap included — so this
 * report and the overview tiles can never be asked two different questions.
 *
 * Mounted here rather than in AdminModule for the reason TranslationModule and
 * SiteSettingsModule give: it needs the global RolesGuard and nothing else
 * from that module's graph.
 */
@Controller("admin/analytics/traffic-sources")
@Roles("STAFF", "ADMIN")
export class AdminTrafficController {
  constructor(private readonly traffic: TrafficService) {}

  @Get()
  async report(
    @Query(new ZodValidationPipe(metricsWindowQuerySchema))
    query: { from: Date; to: Date; currency: string },
  ): Promise<TrafficSourceReport> {
    return this.traffic.report(query);
  }
}
