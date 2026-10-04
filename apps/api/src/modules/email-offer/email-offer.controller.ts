import { Body, Controller, HttpCode, HttpStatus, Post, Req, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { emailOfferRequestSchema, type EmailOfferRequest, type EmailOfferResponse } from "@nexum/contracts";
import { Public } from "../../common/decorators/public.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { extractClientIp } from "../auth/guards/rate-limit.guard";
import { THROTTLE_RULES, Throttle } from "../throttler/throttle.decorator";
import { ThrottleGuard } from "../throttler/throttle.guard";
import { EmailOfferService } from "./email-offer.service";

@ApiTags("email-offer")
@Controller("email-offer")
export class EmailOfferController {
  constructor(private readonly offers: EmailOfferService) {}

  @Public()
  @UseGuards(ThrottleGuard)
  @Throttle(THROTTLE_RULES.emailOffer)
  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: "Request a first-purchase discount by email" })
  submit(
    @Body(new ZodValidationPipe(emailOfferRequestSchema)) body: EmailOfferRequest,
    @Req() request: unknown,
  ): Promise<EmailOfferResponse> {
    return this.offers.submit(body, extractClientIp(request));
  }
}
