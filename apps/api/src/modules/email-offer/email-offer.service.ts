import { Inject, Injectable } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import type { EmailOfferRequest, EmailOfferResponse } from "@nexum/contracts";
import type { ServerEnv } from "@nexum/config";
import { storefrontUrl } from "@nexum/i18n";
import type { Logger } from "@nexum/observability";
import { SERVER_CONFIG } from "../config/config.module";
import { LOGGER } from "../observability/logger.module";
import { PrismaService } from "../prisma/prisma.service";
import { CAPTCHA_VERIFIER, type CaptchaVerifier } from "../auth/ports/captcha.port";

const RESEND_INTERVAL_MS = 60 * 60 * 1000;
const ACCEPTED: EmailOfferResponse = { received: true };

/** Issues one personal 10% code per email, with durable email delivery. */
@Injectable()
export class EmailOfferService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CAPTCHA_VERIFIER) private readonly captcha: CaptchaVerifier,
    @Inject(SERVER_CONFIG) private readonly config: ServerEnv,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async submit(request: EmailOfferRequest, clientIp: string | null): Promise<EmailOfferResponse> {
    const verified = await this.captcha.verify(request.turnstileToken ?? "", clientIp);
    if (!verified) {
      this.logger.warn("Email offer request dropped: captcha verification failed");
      return ACCEPTED;
    }

    // A paid invoice is durable proof of a prior purchase even after a refund or
    // later status change. The neutral response does not reveal order history.
    const priorPurchase = await this.prisma.order.findFirst({
      where: { email: request.email, invoiceNumber: { not: null } },
      select: { id: true },
    });
    if (priorPurchase !== null) return ACCEPTED;

    const now = new Date();
    const shopUrl = storefrontUrl(this.config.STOREFRONT_URL, request.locale, "/products");
    const existing = await this.prisma.emailOffer.findUnique({
      where: { email: request.email },
      include: { discount: true },
    });

    if (existing !== null) {
      if (existing.discount.deletedAt !== null || existing.discount.timesRedeemed > 0) return ACCEPTED;
      const cutoff = new Date(now.getTime() - RESEND_INTERVAL_MS);
      if (existing.lastEmailedAt > cutoff) return ACCEPTED;

      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.emailOffer.updateMany({
          where: { id: existing.id, lastEmailedAt: { lte: cutoff } },
          data: { lastEmailedAt: now, locale: request.locale },
        });
        if (claimed.count === 0) return;
        await tx.outboxMessage.create({
          data: { topic: "email", payload: {
            templateKey: "email-offer", to: request.email, locale: request.locale,
            payload: { code: existing.discount.code, shopUrl },
          } },
        });
      });
      return ACCEPTED;
    }

    const code = `NEXUM10-${randomBytes(12).toString("hex").toUpperCase()}`;
    try {
      await this.prisma.$transaction(async (tx) => {
        const discount = await tx.discount.create({
          data: {
            code, type: "PERCENTAGE", value: 1_000,
            maxRedemptions: 1, maxRedemptionsPerCustomer: 1, stackable: false,
          },
        });
        await tx.emailOffer.create({
          data: {
            email: request.email, discountId: discount.id, locale: request.locale,
            lastEmailedAt: now,
          },
        });
        await tx.outboxMessage.create({
          data: { topic: "email", payload: {
            templateKey: "email-offer", to: request.email, locale: request.locale,
            payload: { code, shopUrl },
          } },
        });
      });
    } catch (error) {
      // A simultaneous request for this address is won by the unique email
      // constraint; its transaction has already queued the same offer.
      if (isUniqueViolation(error)) return ACCEPTED;
      throw error;
    }
    return ACCEPTED;
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
