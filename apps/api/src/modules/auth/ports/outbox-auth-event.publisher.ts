import { Inject, Injectable } from "@nestjs/common";

import type { ServerEnv } from "@nexum/config";
import type { Locale } from "@nexum/contracts";
import type { Logger } from "@nexum/observability";

import { SERVER_CONFIG } from "../../config/config.module";
import { LOGGER } from "../../observability/logger.module";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthDomainEvent, AuthEventPublisher } from "./auth-events.port";

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

/** Clamp a positive integer into an inclusive range, so a schema bound cannot be violated. */
function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

/** Drop a trailing slash so the concatenated path never doubles it. */
function baseUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

/**
 * REAL binding for the auth event publisher (replaces `InMemoryAuthEventPublisher`).
 *
 * The `InMemory` default pushed every event — INCLUDING the raw verification and
 * reset tokens — into an array and dropped it, so no verification or reset mail
 * was ever deliverable. Verification is required before a first order, so that
 * left the whole customer flow a dead end.
 *
 * This writer turns the two token-bearing events into `email` outbox rows. It
 * emits the FULLY-HYDRATED shape (`{ templateKey, to, locale, payload }`) rather
 * than an order reference: the reset/verify link can only be built here, at emit
 * time, from the one-time token that never touches the database in clear text.
 * `EmailOutboxHandler` sends it; `EmailService` owns delivery, suppression
 * exemption (spec §10) and the log.
 *
 * DURABILITY NOTE: `AuthService` calls `publish` AFTER the state-change
 * transaction commits (its wrapper swallows any error so a mail hiccup can never
 * fail a registration). This writer matches that contract — a single insert into
 * `outbox_message`. A crash in the millisecond between commit and this insert
 * loses the mail; the resend path (`POST /auth/verify-email/resend`) is the
 * recovery, and moving the enqueue INTO the state transaction would require
 * threading a tx handle through the port, which is a larger auth-internal change
 * owned elsewhere.
 *
 * The raw token is written into the outbox payload because the link needs it. It
 * is NEVER logged here, and a processed row that still holds it is pruned by the
 * retention sweep (spec §5) — see followUps.
 */
@Injectable()
export class OutboxAuthEventPublisher implements AuthEventPublisher {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(SERVER_CONFIG) private readonly config: ServerEnv,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async publish(event: AuthDomainEvent): Promise<void> {
    switch (event.type) {
      case "auth.customer.registered":
      case "auth.email_verification.requested":
        await this.enqueueVerifyEmail(event.email, event.locale, event.verificationToken, {
          occurredAt: event.occurredAt,
          expiresAt: event.expiresAt,
        });
        return;

      case "auth.password_reset.requested":
        await this.enqueueResetPassword(event.email, event.locale, event.resetToken, {
          occurredAt: event.occurredAt,
          expiresAt: event.expiresAt,
        });
        return;

      // The remaining events are security-relevant but have no customer-facing
      // template today (completed/changed confirmations, 2FA toggles, lockouts,
      // refresh-reuse). They are audited elsewhere; nothing to enqueue here.
      default:
        this.logger.debug(
          { eventType: event.type, customerId: event.customerId },
          "Auth event has no email template; not enqueued",
        );
        return;
    }
  }

  private async enqueueVerifyEmail(
    email: string,
    locale: Locale,
    token: string,
    window: { readonly occurredAt: Date; readonly expiresAt: Date },
  ): Promise<void> {
    const expiresInHours = clamp(
      (window.expiresAt.getTime() - window.occurredAt.getTime()) / HOUR_MS,
      1,
      168,
    );
    await this.enqueue("verify-email", email, locale, {
      firstName: this.greetingName(email),
      verifyUrl: `${this.authBase(locale)}/verify-email?token=${encodeURIComponent(token)}`,
      expiresInHours,
    });
  }

  private async enqueueResetPassword(
    email: string,
    locale: Locale,
    token: string,
    window: { readonly occurredAt: Date; readonly expiresAt: Date },
  ): Promise<void> {
    const expiresInMinutes = clamp(
      (window.expiresAt.getTime() - window.occurredAt.getTime()) / MINUTE_MS,
      1,
      1440,
    );
    await this.enqueue("reset-password", email, locale, {
      firstName: this.greetingName(email),
      resetUrl: `${this.authBase(locale)}/reset-password?token=${encodeURIComponent(token)}`,
      expiresInMinutes,
    });
  }

  private async enqueue(
    templateKey: "verify-email" | "reset-password",
    to: string,
    locale: Locale,
    payload: Record<string, string | number>,
  ): Promise<void> {
    await this.prisma.outboxMessage.create({
      data: {
        topic: "email",
        payload: { templateKey, to, locale, payload },
      },
    });
    this.logger.info(
      { templateKey, locale },
      "Auth email enqueued to the outbox",
    );
  }

  /** Auth lives in the dashboard (spec §8); `en` is prefixed, `es` is the root. */
  private authBase(locale: Locale): string {
    const base = baseUrl(this.config.DASHBOARD_URL);
    return locale === "en" ? `${base}/en` : base;
  }

  /**
   * A greeting name without leaking anything the event did not carry.
   *
   * The auth events intentionally do not include the customer's name, so it is
   * derived from the email's local part — always present, always non-empty for a
   * valid address, and bounded to the template's 120-char limit. The renderer
   * escapes it, so an address-shaped injection is inert.
   */
  private greetingName(email: string): string {
    const localPart = email.split("@")[0] ?? "";
    const trimmed = localPart.trim();
    if (trimmed.length === 0) {
      return "Cliente";
    }
    return trimmed.slice(0, 120);
  }
}
