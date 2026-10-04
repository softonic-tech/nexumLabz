import { Module } from "@nestjs/common";
import type { ServerEnv } from "@nexum/config";
import type { Logger } from "@nexum/observability";
import { SERVER_CONFIG } from "../config/config.module";
import { LOGGER } from "../observability/logger.module";
import { PrismaModule } from "../prisma/prisma.module";
import { ThrottlerModule } from "../throttler/throttler.module";
import { AlwaysAllowCaptchaVerifier, CAPTCHA_VERIFIER, type CaptchaVerifier } from "../auth/ports/captcha.port";
import { TurnstileCaptchaVerifier } from "../auth/ports/turnstile-captcha.verifier";
import { EmailOfferController } from "./email-offer.controller";
import { EmailOfferService } from "./email-offer.service";

@Module({
  imports: [PrismaModule, ThrottlerModule],
  controllers: [EmailOfferController],
  providers: [
    EmailOfferService,
    {
      provide: CAPTCHA_VERIFIER,
      inject: [SERVER_CONFIG, LOGGER],
      useFactory: (config: ServerEnv, logger: Logger): CaptchaVerifier =>
        config.TURNSTILE_SECRET_KEY === undefined || config.TURNSTILE_SECRET_KEY === ""
          ? new AlwaysAllowCaptchaVerifier()
          : new TurnstileCaptchaVerifier({ secretKey: config.TURNSTILE_SECRET_KEY }, logger),
    },
  ],
})
export class EmailOfferModule {}
