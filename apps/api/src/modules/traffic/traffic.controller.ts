import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  recordVisitSchema,
  type RecordVisit,
  type RecordVisitResponse,
} from "@nexum/contracts";

import { Public } from "../../common/decorators/public.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { THROTTLE_RULES, Throttle } from "../throttler/throttle.decorator";
import { ThrottleGuard } from "../throttler/throttle.guard";
import { TrafficService } from "./traffic.service";

/**
 * `POST /v1/visits` — the storefront reports one landing (NX-20).
 *
 * Anonymous and public, like the contact form, but far cheaper to abuse: it
 * sends nothing and moves no money, so the worst a burst can do is inflate a
 * counter. The `visit` throttle bucket caps that per client IP, and the browser
 * posts here DIRECTLY (never through a storefront route handler), so the IP is
 * the visitor's own — see `lib/api/contact.ts` for why that matters.
 *
 * The body is the raw signals only, `.strict()`: the API classifies them, and
 * a click id or a full URL is refused rather than stored.
 */
@ApiTags("traffic")
@Controller("visits")
export class TrafficController {
  constructor(private readonly traffic: TrafficService) {}

  @Public()
  @UseGuards(ThrottleGuard)
  @Throttle(THROTTLE_RULES.visit)
  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: "Count one storefront landing under its traffic source" })
  async record(
    @Body(new ZodValidationPipe(recordVisitSchema)) body: RecordVisit,
  ): Promise<RecordVisitResponse> {
    return { source: await this.traffic.recordVisit(body) };
  }
}
