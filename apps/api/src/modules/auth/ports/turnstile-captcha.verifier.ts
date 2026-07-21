import type { Logger } from "@nexum/observability";
import { z } from "zod";

import type { CaptchaVerifier } from "./captcha.port";

/**
 * The real Cloudflare Turnstile adapter.
 *
 * `registerRequestSchema` and `requestPasswordResetSchema` in @nexum/contracts
 * both REQUIRE a `turnstileToken`. Until this exists, `AlwaysAllowCaptchaVerifier`
 * accepted any string, so the field looked like a control in review while
 * verifying nothing. This POSTs the token to Cloudflare's siteverify endpoint
 * with the secret key and honours the verdict.
 *
 * FAILURE POLICY — deliberate, and consistent with the codebase's existing
 * stance (see AlwaysAllowCaptchaVerifier's comment):
 *  - An explicit `{ success: false }` from Cloudflare (a forged, absent, reused
 *    or expired token) is REJECTED. This is the abuse traffic the control exists
 *    to stop, and it is the overwhelming majority of it.
 *  - A transport failure — timeout, non-2xx, or an unparseable body — FAILS
 *    OPEN and logs a warning. Captcha is an abuse-mitigation layer, not an
 *    authorisation control, and the endpoints it guards are independently
 *    protected by rate limiting and account lockout. Coupling a customer's
 *    ability to register to Cloudflare's uptime would trade a small abuse window
 *    for a real availability outage.
 */

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Cloudflare is normally sub-second; cap the wait so a hung request cannot pin a handler. */
const DEFAULT_TIMEOUT_MS = 4_000;

/** Only `success` is load-bearing; the rest of the payload is stripped. */
const siteverifyResponseSchema = z.object({ success: z.boolean() });

export interface TurnstileOptions {
  readonly secretKey: string;
  readonly timeoutMs?: number;
}

export class TurnstileCaptchaVerifier implements CaptchaVerifier {
  constructor(
    private readonly options: TurnstileOptions,
    private readonly logger: Logger,
  ) {}

  async verify(token: string, remoteIp: string | null): Promise<boolean> {
    // An empty token never round-trips: Cloudflare would reject it anyway, and
    // skipping the call keeps a trivial bot from spending our siteverify budget.
    if (token.trim() === "") {
      return false;
    }

    const form = new URLSearchParams({
      secret: this.options.secretKey,
      response: token,
    });
    if (remoteIp !== null) {
      form.set("remoteip", remoteIp);
    }

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    );

    try {
      const response = await fetch(SITEVERIFY_URL, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: form,
        signal: controller.signal,
      });

      if (!response.ok) {
        this.logger.warn(
          { status: response.status },
          "Turnstile siteverify returned a non-2xx response; failing open",
        );
        return true;
      }

      const body: unknown = await response.json();
      const parsed = siteverifyResponseSchema.safeParse(body);
      if (!parsed.success) {
        this.logger.warn(
          "Turnstile siteverify returned an unexpected shape; failing open",
        );
        return true;
      }

      return parsed.data.success;
    } catch (cause) {
      this.logger.warn(
        { err: cause instanceof Error ? cause.message : String(cause) },
        "Turnstile siteverify request failed; failing open",
      );
      return true;
    } finally {
      clearTimeout(timer);
    }
  }
}
