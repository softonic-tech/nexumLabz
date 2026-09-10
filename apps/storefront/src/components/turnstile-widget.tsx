"use client";

import { useEffect } from "react";

/**
 * Cloudflare Turnstile, rendered implicitly.
 *
 * Implicit rendering means Cloudflare's script finds any `.cf-turnstile` element
 * and injects a hidden `<input name="cf-turnstile-response">` into the enclosing
 * `<form>`, which the form reads via `FormData` at submit — no explicit render
 * callback and no extra state to thread through.
 *
 * The whole thing is gated on `NEXT_PUBLIC_TURNSTILE_SITE_KEY`: with no site key
 * (local dev, or before the key is provisioned) it renders nothing and the
 * contact form keeps working exactly as before. The server side is gated the
 * same way on `TURNSTILE_SECRET_KEY`, so the two turn on together in production.
 *
 * TWO CALLERS, TWO CONTRACTS — read `readTurnstileToken` below before adding a
 * third. The contact endpoint models a missing token as an explicit `null`;
 * `registerRequestSchema` and `resendVerificationSchema` require a NON-EMPTY
 * string and would 400 on one.
 */
export function TurnstileWidget() {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

  useEffect(() => {
    if (siteKey === undefined || siteKey.length === 0) {
      return;
    }
    const scriptId = "cf-turnstile-script";
    if (document.getElementById(scriptId) !== null) {
      return;
    }
    const script = document.createElement("script");
    script.id = scriptId;
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
  }, [siteKey]);

  if (siteKey === undefined || siteKey.length === 0) {
    return null;
  }

  return <div className="cf-turnstile" data-sitekey={siteKey} data-theme="light" />;
}

/**
 * Sent by the auth forms when no site key is configured.
 *
 * Deliberately self-describing: if this string ever appears in a PRODUCTION API
 * log, the widget is misconfigured and the endpoint is unprotected. A value like
 * `""` or `"token"` would not say so — and `""` would not even arrive, because
 * `registerRequestSchema` requires `turnstileToken: z.string().min(1)`.
 *
 * Ported verbatim from the dashboard (`components/auth/turnstile.tsx`) so the
 * same needle greps across both apps' logs.
 */
export const UNCONFIGURED_TURNSTILE_TOKEN = "turnstile-not-configured";

/**
 * Cloudflare's widget object, declared onto `Window` and narrowed to the ONE
 * call made here.
 *
 * DECLARATION MERGING RATHER THAN A LOCAL TYPE: assigning `window` to a type
 * whose members are all optional is rejected outright (TS2559, "no properties
 * in common") because TypeScript treats that as a weak type. Augmenting the
 * interface says the true thing instead — the script ADDS this property to the
 * real window — and it needs no cast, so the optional chaining below is still
 * doing genuine runtime narrowing rather than papering over an assertion.
 */
declare global {
  interface Window {
    /** Injected by Cloudflare's api.js; absent until that script has loaded. */
    readonly turnstile?: { readonly reset?: () => void };
  }
}

/**
 * Discard the solved token and solve again.
 *
 * A TURNSTILE TOKEN IS SINGLE-USE. Cloudflare answers `timeout-or-duplicate` the
 * second time one is presented, so "send another code" — which reads the same
 * widget again — would post a spent token and be refused, every time, for every
 * customer. The failure surfaces as a rejected request rather than anything
 * naming the captcha, so it reads as a broken code flow.
 *
 * Called after each request completes, so a fresh token is ready before the
 * customer can click again.
 */
export function resetTurnstile(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.turnstile?.reset?.();
}

/**
 * The widget's token, read out of a submitted form.
 *
 * WHY THIS EXISTS AT ALL, given `ContactForm` reads the same hidden input with
 * `new FormData(form).get(...)` and sends `null`. `contactRequestSchema` models
 * "I have no captcha" as a value (`.nullable().default(null)`); the auth schemas
 * do not — they demand a non-empty string. `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is
 * BLANK in the checked-in `apps/storefront/.env.local`, so the widget renders
 * nothing, no hidden input is ever injected, and a form that forwarded the empty
 * result would fail zod validation at the API in exactly the environment it is
 * developed and tested in — a 400 that reads as a form bug and is a config one.
 *
 * The placeholder closes that: with no `TURNSTILE_SECRET_KEY` the API binds
 * `AlwaysAllowCaptchaVerifier` and accepts it, so registration works with no
 * Cloudflare account; with a secret set, `TurnstileCaptchaVerifier` POSTs it to
 * siteverify and Cloudflare rejects it like any other forgery. Nothing is
 * weakened where the control is actually switched on.
 *
 * Narrowed through `unknown` rather than cast: `elements.namedItem` returns a
 * union that includes `RadioNodeList`, and asserting it is an input is a lie the
 * compiler accepts right up until a field is renamed.
 */
export function readTurnstileToken(form: HTMLFormElement): string | null {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  if (siteKey === undefined || siteKey.length === 0) {
    return UNCONFIGURED_TURNSTILE_TOKEN;
  }

  const element: unknown = form.elements.namedItem("cf-turnstile-response");
  if (element instanceof HTMLInputElement && element.value !== "") {
    return element.value;
  }

  // CONFIGURED BUT UNSOLVED -> refuse HERE, and this reversal matters.
  //
  // Returning the placeholder sent a string the API is GUARANTEED to reject,
  // because the two halves of this control live in different places: the secret
  // is a runtime variable on the API, while NEXT_PUBLIC_TURNSTILE_SITE_KEY is
  // inlined by Next at BUILD time. So an image built before the site key existed
  // reaches this branch for EVERY visitor, and every sign-up, resend and reset
  // fails with "Bot verification failed" — a total outage, reported to the
  // customer as though their form were wrong, with a clean API boot and nothing
  // in the logs naming the cause.
  //
  // `null` says "this browser produced no token". The caller renders copy the
  // customer can act on (reload) instead of posting a doomed request.
  return null;
}
