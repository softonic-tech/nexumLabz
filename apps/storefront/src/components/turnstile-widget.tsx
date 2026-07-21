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
