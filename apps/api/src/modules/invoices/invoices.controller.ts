import {
  Controller,
  Get,
  Headers,
  Param,
  Res,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import { Public } from "../../common/decorators/public.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { THROTTLE_RULES, Throttle } from "../throttler/throttle.decorator";
import { ThrottleGuard } from "../throttler/throttle.guard";
import { orderNumberParamSchema } from "../orders/dto/orders.dto";
import { InvoicesService } from "./invoices.service";

interface HeaderWriter {
  setHeader(name: string, value: string): void;
}

@Controller("invoices")
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Public()
  @UseGuards(ThrottleGuard)
  @Throttle(THROTTLE_RULES.catalogRead)
  @Get(":orderNumber/download")
  async download(
    @Param("orderNumber", new ZodValidationPipe(orderNumberParamSchema)) orderNumber: string,
    @Headers("x-invoice-download-token") token: string | undefined,
    @Res({ passthrough: true }) response: HeaderWriter,
  ): Promise<StreamableFile> {
    const receipt = await this.invoices.download(orderNumber, token ?? "");
    response.setHeader("Cache-Control", "private, no-store");
    return new StreamableFile(receipt.bytes, {
      type: "application/pdf",
      disposition: `attachment; filename="${receipt.filename}"`,
      length: receipt.bytes.byteLength,
    });
  }
}
