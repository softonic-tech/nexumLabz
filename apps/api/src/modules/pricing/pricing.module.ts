import { Module } from "@nestjs/common";

import { ThrottlerModule } from "../throttler/throttler.module";
import { PromotionService } from "./promotion.service";
import { PromotionsController } from "./promotions.controller";

/**
 * PricingModule — store-wide promotions.
 *
 * Today: the 2x1 (`PromotionService`), whose window lives in config and whose
 * free units the cart and the order compute from it. Net/tax/gross derivation
 * and price history still live with the catalog and `@nexum/money`.
 */
@Module({
  imports: [ThrottlerModule],
  controllers: [PromotionsController],
  providers: [PromotionService],
  exports: [PromotionService],
})
export class PricingModule {}
