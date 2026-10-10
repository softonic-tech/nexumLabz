import { Module } from "@nestjs/common";
import { ThrottlerModule } from "../throttler/throttler.module";
import { InvoicesController } from "./invoices.controller";
import { InvoicesService } from "./invoices.service";

/**
 * Serves the paid order's receipt as a signed, time-limited PDF download.
 * Invoice numbering remains allocated transactionally when the order is paid.
 */
@Module({
  // The download route is rate limited, and ThrottlerModule is deliberately
  // not global — every module whose controller uses ThrottleGuard imports it.
  imports: [ThrottlerModule],
  controllers: [InvoicesController],
  providers: [InvoicesService],
})
export class InvoicesModule {}
