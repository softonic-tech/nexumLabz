"use client";

import Script from "next/script";
import { publicEnv } from "@/lib/env";

/**
 * Cloudflare Turnstile widget for the three endpoints that create an account or
 * send mail (register, resend-verification, password-reset request).
 *
 * BEHAVIOUR WHEN UNCONFIGURED. `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is optional
 * outside production, so this renders nothing when it is absent and
 * `readTurnstileToken` returns a placeholder. The API's schema requires a
 * non-empty `turnstileToken`, and its verifier is documented to fail OPEN when
 * no secret is set — so a local dev environment works with no Cloudflare
 * account, while production (where `libs/config` refuses to boot without
 * TURNSTILE_SECRET_KEY) genuinely verifies. Sending an empty string instead
 * would fail schema validation and look like a form bug.
 */

/**
 * Sent when no site key is configured. Deliberately self-describing: if this
 * string ever shows up in a production API log, the widget is misconfigured and
 * the endpoint is unprotected — a value like `""` or `"token"` would not say so.
 */
export const UNCONFIGURED_TURNSTILE_TOKEN = "turnstile-not-configured";

export function TurnstileWidget() {
  if (publicEnv.turnstileSiteKey === "") {
    return null;
  }

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js"
        strategy="afterInteractive"
      />
      {/* Implicit rendering: the script finds this element by class and injects
          a hidden `cf-turnstile-response` input, which readTurnstileToken picks
          up from the surrounding form. */}
      <div
        className="cf-turnstile"
        data-sitekey={publicEnv.turnstileSiteKey}
        data-appearance="interaction-only"
        style={{ marginBottom: 16 }}
      />
    </>
  );
}

/**
 * Extracts the widget's token from a submitted form.
 *
 * Narrows through `unknown` rather than casting: `elements.namedItem` returns a
 * union that includes `RadioNodeList`, and asserting it is an input would be a
 * lie the compiler happily accepts right up until a field is renamed.
 */
export function readTurnstileToken(form: HTMLFormElement): string {
  if (publicEnv.turnstileSiteKey === "") {
    return UNCONFIGURED_TURNSTILE_TOKEN;
  }

  const element: unknown = form.elements.namedItem("cf-turnstile-response");
  if (element instanceof HTMLInputElement && element.value !== "") {
    return element.value;
  }

  // The widget has not solved yet. Returning the placeholder lets the request
  // proceed and be rejected by the API with a clear "bot verification failed",
  // rather than being blocked here with a message the user cannot act on.
  return UNCONFIGURED_TURNSTILE_TOKEN;
}
