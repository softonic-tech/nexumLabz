import { Module } from "@nestjs/common";
import type { ServerEnv } from "@nexum/config";
import type { Logger } from "@nexum/observability";

import { SERVER_CONFIG } from "../config/config.module";
import { LOGGER } from "../observability/logger.module";
import { PrismaModule } from "../prisma/prisma.module";
import { ThrottlerModule } from "../throttler/throttler.module";
import {
  AlwaysAllowCaptchaVerifier,
  CAPTCHA_VERIFIER,
  type CaptchaVerifier,
} from "../auth/ports/captcha.port";
import { TurnstileCaptchaVerifier } from "../auth/ports/turnstile-captcha.verifier";
import { CLOCK, systemClock } from "../auth/ports/clock.port";
import { AffiliateApplicationController } from "./affiliate-application.controller";
import { AffiliateApplicationService } from "./affiliate-application.service";
import { AdminAffiliatesController } from "./admin-affiliates.controller";
import { AffiliateAdminService } from "./affiliate-admin.service";

/**
 * AffiliatesModule — the public application form (§5) and the admin
 * affiliates screen (§14), together.
 *
 * BINDS ITS OWN CAPTCHA VERIFIER, exactly like `ContactModule` — see that
 * module's own doc comment for why: one small provider borrowed from a
 * module that would otherwise drag in auth's whole dependency graph, and
 * `AuthModule` does not export `CAPTCHA_VERIFIER` anyway. The IMPLEMENTATION
 * is imported, not duplicated, so there is still exactly one verifier in the
 * codebase and one failure policy.
 */
@Module({
  imports: [PrismaModule, ThrottlerModule],
  controllers: [AffiliateApplicationController, AdminAffiliatesController],
  providers: [
    AffiliateApplicationService,
    AffiliateAdminService,
    { provide: CLOCK, useValue: systemClock },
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
export class AffiliatesModule {}
