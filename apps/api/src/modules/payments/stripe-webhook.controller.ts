import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
} from "@nestjs/common";
import { ApiExcludeEndpoint, ApiTags } from "@nestjs/swagger";
import type { Logger } from "@nexum/observability";
import type Stripe from "stripe";

import { Public } from "../../common/decorators/public.decorator";
import { LOGGER } from "../observability/logger.module";
import { STRIPE_GATEWAY, type StripeGateway } from "./stripe/stripe.gateway";
import { StripeWebhookService, type WebhookOutcome } from "./stripe-webhook.service";

/**
 * The RAW request body, as attached by `NestFactory.create(AppModule, {
 * rawBody: true })`.
 *
 * Declared structurally rather than importing Express's `Request` type: this is
 * the only property the handler touches, and depending on the whole framework
 * request type here would couple the payments module to the HTTP adapter.
 */
export interface RawBodyRequest {
  readonly rawBody?: Buffer;
}

export interface WebhookAck {
  readonly received: true;
  readonly outcome: WebhookOutcome["status"];
}

@ApiTags("payments")
@Controller("webhooks/stripe")
export class StripeWebhookController {
  constructor(
    private readonly webhooks: StripeWebhookService,
    @Inject(STRIPE_GATEWAY) private readonly stripe: StripeGateway,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /**
   * The Stripe webhook endpoint.
   *
   * `@Public()` because it authenticates by SIGNATURE, not by session — Stripe
   * has no cookie. That makes the signature check the entire security boundary:
   * without it, anyone on the internet could POST `payment_intent.succeeded`
   * and mark any order paid. Hence the forged-signature test.
   *
   * Always answers 200 for a verified event, including one it chooses to ignore
   * or has already seen. A non-2xx makes Stripe retry, and retrying an event we
   * deliberately skipped just fills the queue.
   */
  @Public()
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiExcludeEndpoint()
  async handle(
    @Req() request: RawBodyRequest,
    @Headers("stripe-signature") signature: string | undefined,
  ): Promise<WebhookAck> {
    if (signature === undefined || signature.length === 0) {
      throw new BadRequestException({
        code: "MISSING_SIGNATURE",
        message: "Missing stripe-signature header",
      });
    }

    const rawBody = request.rawBody;

    if (rawBody === undefined) {
      // Distinguished from a bad signature deliberately. This particular
      // failure means `rawBody: true` was lost from the bootstrap, and it
      // presents as "every webhook 400s" — the single most common Stripe
      // integration defect. A generic signature error would send the next
      // person debugging in entirely the wrong direction.
      this.logger.error(
        {},
        "Raw body unavailable — NestFactory must be created with { rawBody: true }",
      );
      throw new BadRequestException({
        code: "RAW_BODY_UNAVAILABLE",
        message: "Request body was not available in raw form",
      });
    }

    let event: Stripe.Event;

    try {
      event = this.stripe.constructWebhookEvent(rawBody, signature);
    } catch (error) {
      // Log the reason, return a generic one. An attacker probing signatures
      // learns nothing from the response.
      this.logger.warn(
        { reason: error instanceof Error ? error.message : "unknown" },
        "Rejected Stripe webhook with an invalid signature",
      );

      throw new BadRequestException({
        code: "INVALID_SIGNATURE",
        message: "Signature verification failed",
      });
    }

    const outcome = await this.webhooks.handleEvent(event);

    this.logger.info(
      { eventId: event.id, eventType: event.type, outcome: outcome.status },
      "Stripe webhook processed",
    );

    return { received: true, outcome: outcome.status };
  }
}
