import { Controller, Get, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { CurrentPromotionResponse } from "@nexum/contracts";

import { Public } from "../../common/decorators/public.decorator";
import { THROTTLE_RULES, Throttle } from "../throttler/throttle.decorator";
import { ThrottleGuard } from "../throttler/throttle.guard";
import { PromotionService } from "./promotion.service";

@ApiTags("promotions")
@Controller("promotions")
export class PromotionsController {
  constructor(private readonly promotions: PromotionService) {}

  /**
   * The promotion running now, for the storefront's banners and countdown.
   * Depends on no caller input, so it is a plain cacheable GET on the
   * catalog-read budget.
   */
  @Public()
  @UseGuards(ThrottleGuard)
  @Throttle(THROTTLE_RULES.catalogRead)
  @Get("current")
  @ApiOperation({ summary: "The promotion running now, or null" })
  current(): CurrentPromotionResponse {
    return { promotion: this.promotions.current() };
  }
}
