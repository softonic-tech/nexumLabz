"use client";

import {
  TurnstileWidget as SharedTurnstileWidget,
  UNCONFIGURED_TURNSTILE_TOKEN,
  readTurnstileToken as readSharedTurnstileToken,
  resetTurnstile,
} from "@nexum/ui";

/**
 * The storefront's binding of the shared Turnstile widget (`@nexum/ui`) to its
 * site key. The implementation — explicit rendering, so a form reached by a
 * client-side navigation still gets a widget — lives in
 * `libs/ui/src/turnstile/turnstile-widget.tsx`; read that file for the why.
 *
 * WHY THIS MODULE STILL EXISTS: `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is inlined by
 * Next only where it is written as a static member expression in THIS app's
 * source, so the read has to happen here, not in the lib. It is read at call
 * time (not captured at module load) so tests can set it per case.
 *
 * TWO CALLERS, TWO CONTRACTS — the contact and affiliate endpoints model a
 * missing token as an explicit `null` and read the hidden input through
 * `FormData`; the auth schemas (`registerRequestSchema`,
 * `resendVerificationSchema`, login-code) require a NON-EMPTY string and go
 * through `readTurnstileToken`, which never returns `""`.
 */

export { UNCONFIGURED_TURNSTILE_TOKEN, resetTurnstile };

interface TurnstileWidgetProps {
  /** Called with each solved token. The hidden input is populated regardless. */
  readonly onVerify?: (token: string) => void;
  /** Called when a solved token expires (Turnstile then re-solves by itself). */
  readonly onExpire?: () => void;
  /** Called with Cloudflare's error code when the challenge fails. */
  readonly onError?: (errorCode: string) => void;
}

export function TurnstileWidget(props: TurnstileWidgetProps = {}) {
  return (
    <SharedTurnstileWidget
      siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
      theme="light"
      {...props}
    />
  );
}

/**
 * The widget's token from a submitted form: the placeholder when no site key is
 * configured, the token when solved, and `null` when configured but unsolved —
 * see `readTurnstileToken` in `@nexum/ui` for why that last case refuses
 * locally instead of sending the placeholder.
 */
export function readTurnstileToken(form: HTMLFormElement): string | null {
  return readSharedTurnstileToken(form, process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
}
