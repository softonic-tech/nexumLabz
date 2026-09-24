"use client";

import { useEffect, useRef } from "react";

/**
 * Cloudflare Turnstile, rendered EXPLICITLY.
 *
 * WHY EXPLICIT, AND WHY IT IS A BUG FIX RATHER THAN A PREFERENCE. This widget
 * used to load api.js in implicit mode, which scans the DOM for `.cf-turnstile`
 * exactly ONCE — when the script first executes. The script is loaded once per
 * page, but the App Router swaps pages without reloading it, so a form reached
 * by a client-side navigation (contact, sign-in, sign-up, affiliate) mounted
 * AFTER that scan and never got a widget. No widget, no token: every submit was
 * refused as unsolved, for every visitor who did not land on the form directly.
 *
 * Now each mounted widget calls `turnstile.render` on its own container and
 * `turnstile.remove` when it unmounts, so the widget's lifetime is the React
 * component's lifetime, whichever way the page was reached.
 *
 * THE FORMS' CONTRACT IS UNCHANGED. Explicit rendering still injects a hidden
 * `<input name="cf-turnstile-response">` into the container (Turnstile's
 * `response-field` defaults to true), so it still lands inside the enclosing
 * `<form>` and every caller keeps reading it through `FormData` /
 * `readTurnstileToken`. The callback props are optional extras.
 *
 * The whole thing is gated on `NEXT_PUBLIC_TURNSTILE_SITE_KEY`: with no site key
 * (local dev, or before the key is provisioned) it renders nothing, loads no
 * script, and the forms fall back as described on `readTurnstileToken`. The
 * server side is gated the same way on `TURNSTILE_SECRET_KEY`.
 *
 * TWO CALLERS, TWO CONTRACTS — read `readTurnstileToken` below before adding a
 * third. The contact endpoint models a missing token as an explicit `null`;
 * `registerRequestSchema` and `resendVerificationSchema` require a NON-EMPTY
 * string and would 400 on one.
 */

const SCRIPT_ID = "cf-turnstile-script";
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/** The subset of Turnstile's render options this component passes. */
interface TurnstileRenderOptions {
  readonly sitekey: string;
  readonly theme?: "light" | "dark" | "auto";
  readonly callback?: (token: string) => void;
  readonly "expired-callback"?: () => void;
  readonly "error-callback"?: (errorCode: string) => void;
}

/**
 * Cloudflare's widget object, narrowed to the calls made here.
 *
 * `render` is typed as possibly returning `undefined` because Cloudflare's own
 * typings do: it gives no id back when the render fails (e.g. a bad container).
 */
interface TurnstileApi {
  render(container: HTMLElement, options: TurnstileRenderOptions): string | undefined;
  remove(widgetId: string): void;
  reset(widgetId?: string): void;
}

/**
 * DECLARATION MERGING RATHER THAN A LOCAL TYPE OR A CAST: the script really does
 * ADD this property to the real window, and it is optional because it is absent
 * until api.js has executed — so every read below is genuine runtime narrowing.
 */
declare global {
  interface Window {
    /** Injected by Cloudflare's api.js; absent until that script has loaded. */
    turnstile?: TurnstileApi;
  }
}

/**
 * ONE download per page, shared by every widget. Reset to `null` on failure so
 * the next widget to mount retries instead of inheriting a rejected promise for
 * the rest of the session.
 */
let scriptPromise: Promise<TurnstileApi> | null = null;

/**
 * Ids of the widgets currently mounted, so `resetTurnstile` can reset exactly
 * the live ones — never a widget that was removed on a navigation away.
 */
const liveWidgets = new Set<string>();

function loadTurnstile(): Promise<TurnstileApi> {
  const ready = window.turnstile;
  if (ready !== undefined) {
    return Promise.resolve(ready);
  }
  if (scriptPromise !== null) {
    return scriptPromise;
  }

  const promise = new Promise<TurnstileApi>((resolve, reject) => {
    // A tag may already be present — e.g. this module was re-evaluated by HMR
    // while the page kept its <head>. Listen to it rather than add a second one.
    const existing = document.getElementById(SCRIPT_ID);
    const script =
      existing instanceof HTMLScriptElement ? existing : document.createElement("script");

    const onLoad = () => {
      const api = window.turnstile;
      if (api === undefined) {
        onError();
        return;
      }
      resolve(api);
    };
    const onError = () => {
      scriptPromise = null;
      script.remove();
      reject(new Error("Cloudflare Turnstile failed to load"));
    };
    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });

    if (script !== existing) {
      script.id = SCRIPT_ID;
      script.src = SCRIPT_SRC;
      // Async is right for a script injected at runtime: nothing waits on it,
      // and `render` is only ever called from the load handler above.
      script.async = true;
      document.head.appendChild(script);
    }
  });
  scriptPromise = promise;
  return promise;
}

interface TurnstileWidgetProps {
  /** Called with each solved token. The hidden input is populated regardless. */
  readonly onVerify?: (token: string) => void;
  /** Called when a solved token expires (Turnstile then re-solves by itself). */
  readonly onExpire?: () => void;
  /** Called with Cloudflare's error code when the challenge fails. */
  readonly onError?: (errorCode: string) => void;
}

export function TurnstileWidget({ onVerify, onExpire, onError }: TurnstileWidgetProps = {}) {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const containerRef = useRef<HTMLDivElement>(null);

  // The LATEST callbacks, read at call time. Putting them in the effect's
  // dependencies instead would remove and re-render the widget — discarding a
  // solved token — every time a parent re-rendered with a new inline function.
  const callbacks = useRef({ onVerify, onExpire, onError });
  useEffect(() => {
    callbacks.current = { onVerify, onExpire, onError };
  });

  useEffect(() => {
    if (siteKey === undefined || siteKey.length === 0) {
      return;
    }
    const container = containerRef.current;
    if (container === null) {
      return;
    }

    // STRICT MODE mounts, unmounts and remounts synchronously. `render` only
    // ever runs in a `.then`, i.e. after that burst, so the first mount's
    // cleanup flips `cancelled` before it could render — render and remove stay
    // balanced and exactly one widget exists.
    let cancelled = false;
    let widgetId: string | undefined;

    loadTurnstile()
      .then((api) => {
        if (cancelled) {
          return;
        }
        const options: TurnstileRenderOptions = {
          sitekey: siteKey,
          theme: "light",
          callback: (token) => callbacks.current.onVerify?.(token),
          "expired-callback": () => callbacks.current.onExpire?.(),
          // Only claimed when a consumer asked: supplying an error callback
          // tells Turnstile the page is handling the error itself.
          ...(callbacks.current.onError === undefined
            ? {}
            : {
                "error-callback": (code: string) => callbacks.current.onError?.(code),
              }),
        };
        widgetId = api.render(container, options);
        if (widgetId !== undefined) {
          liveWidgets.add(widgetId);
        }
      })
      .catch(() => {
        // The script did not load (blocked, offline). There is no widget and
        // so no token: `readTurnstileToken` returns null and the forms show
        // their "reload and try again" copy. The next mount retries the load.
      });

    return () => {
      cancelled = true;
      if (widgetId !== undefined) {
        liveWidgets.delete(widgetId);
        window.turnstile?.remove(widgetId);
      }
    };
  }, [siteKey]);

  if (siteKey === undefined || siteKey.length === 0) {
    return null;
  }

  // Deliberately NOT `.cf-turnstile`: that class is the implicit-mode hook, and
  // this element must only ever be rendered by the explicit call above.
  return <div ref={containerRef} data-testid="turnstile-widget" />;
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
  const api = window.turnstile;
  if (api === undefined) {
    return;
  }
  for (const widgetId of liveWidgets) {
    api.reset(widgetId);
  }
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
