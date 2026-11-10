"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { passwordSchema, type ErrorCode } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { Link } from "@/i18n/navigation";
import { registerCustomer } from "@/lib/api/auth";
import { isApiError } from "@/lib/api";
import { TurnstileWidget, readTurnstileToken } from "./turnstile-widget";
import { trackAccountEvent } from "@/lib/analytics/trackers";

/**
 * Storefront registration.
 *
 * IT POSTS STRAIGHT TO THE API, like the cart and the contact form and unlike
 * sign-in. The rule the storefront follows is narrow: a Next route handler
 * exists ONLY for an endpoint that returns token material, because that pair
 * must never reach a browser. `POST /v1/auth/register` returns a neutral
 * acknowledgement and nothing else — and proxying it would be actively harmful,
 * since the API's throttle guard keys on the socket address and deliberately
 * does not trust `X-Forwarded-For`. Behind our own container every registration
 * in the world would share one bucket. See `lib/api/auth.ts`.
 *
 * THE SUCCESS STATE IS NEUTRAL, AND THERE IS NO OTHER KIND. The API answers the
 * identical 202 whether the address was free or already had an account, so this
 * component has nothing to branch on — which is precisely the property that
 * keeps registration from being an account-existence oracle. There is no
 * `errors.emailTaken` key in the catalogue and there must never be one: copy is
 * as good a leak as a status code, and a UI that distinguished the two cases
 * would rebuild the oracle while passing every other test in this repo.
 *
 * No session is created here either. The address is verified first — signing in
 * an unverified address would let anyone hold a session on a mailbox they do not
 * control.
 */

/**
 * API error codes mapped to a key under `signUp.errors`.
 *
 * A total `Record` over the CLOSED enum, so a new platform error code is a
 * COMPILE error here rather than a blank alert in front of a customer. The API's
 * own message is never rendered: it is English written for a log.
 *
 * Note what is NOT expressible in this map — there is no code meaning "that
 * address is taken", because the endpoint never returns one.
 */
export const SIGN_UP_ERROR_KEY = {
  VALIDATION_FAILED: "validation",
  RATE_LIMITED: "rateLimited",
  UNAUTHENTICATED: "generic",
  FORBIDDEN: "generic",
  NOT_FOUND: "generic",
  CONFLICT: "generic",
  OUT_OF_STOCK: "generic",
  PRICE_CHANGED: "generic",
  PAYMENT_FAILED: "generic",
  ILLEGAL_STATE_TRANSITION: "generic",
  IDEMPOTENCY_KEY_REUSED: "generic",
  INTERNAL_ERROR: "generic",
} as const satisfies Record<ErrorCode, string>;

function errorKeyFor(cause: unknown): string {
  if (isApiError(cause) && cause.code !== null && cause.code in SIGN_UP_ERROR_KEY) {
    return SIGN_UP_ERROR_KEY[cause.code];
  }
  return "generic";
}

export function SignUpForm() {
  const t = useTranslations("signUp");
  const activeLocale = useLocale();
  const preferredLocale = isStorefrontLocale(activeLocale)
    ? activeLocale
    : DEFAULT_STOREFRONT_LOCALE;

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    // Checked here with the SHARED schema so the rule cannot drift from the
    // server's. It is a convenience, not a control — the API validates the same
    // schema again, because anything checked only in a browser is not checked —
    // but it saves the customer one of a small number of rate-limited attempts
    // to be told something we already knew.
    if (!passwordSchema.safeParse(password).success) {
      setErrorKey("passwordHint");
      return;
    }

    // Read BEFORE the first await: React pools nothing here, but the form
    // element is only reliably `event.currentTarget` synchronously.
    const turnstileToken = readTurnstileToken(event.currentTarget);
    if (turnstileToken === null) {
      // The widget is configured but produced nothing — a stale build without
      // the site key inlined, a blocked Cloudflare script, or simply not solved
      // yet. Posting anyway earns a "bot verification failed" the customer
      // cannot act on and which blames their form.
      setErrorKey("captcha");
      return;
    }

    setBusy(true);
    setErrorKey(null);

    try {
      await registerCustomer({
        email,
        password,
        firstName,
        lastName,
        preferredLocale,
        turnstileToken,
        marketingConsent,
      });
      // The account exists (its email still to be confirmed).
      trackAccountEvent({ name: "sign_up", method: "email" });
      setSubmitted(true);
    } catch (cause) {
      setErrorKey(errorKeyFor(cause));
    } finally {
      setBusy(false);
    }
  }

  if (submitted) {
    return (
      <div className="mt-8 rounded border border-accent/40 bg-accent/10 p-6 text-accent-ink">
        <strong className="mb-1 block">{t("successTitle")}</strong>
        {t("successBody")}
      </div>
    );
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="mt-8 space-y-4" noValidate>
      {errorKey !== null && (
        <p role="alert" className="rounded border border-line bg-surface p-3 text-sm text-ink">
          {/* `passwordHint` is reused as the local policy message so there is one
              sentence describing the rule, not two that can drift. */}
          {errorKey === "passwordHint" ? t("passwordHint") : t(`errors.${errorKey}`)}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="firstName" className="block text-sm text-muted">
            {t("firstName")}
          </label>
          <input
            id="firstName"
            name="firstName"
            autoComplete="given-name"
            required
            value={firstName}
            onChange={(event) => setFirstName(event.target.value)}
            className="mt-1 w-full rounded border border-line bg-base p-3"
          />
        </div>
        <div>
          <label htmlFor="lastName" className="block text-sm text-muted">
            {t("lastName")}
          </label>
          <input
            id="lastName"
            name="lastName"
            autoComplete="family-name"
            required
            value={lastName}
            onChange={(event) => setLastName(event.target.value)}
            className="mt-1 w-full rounded border border-line bg-base p-3"
          />
        </div>
      </div>

      <div>
        <label htmlFor="email" className="block text-sm text-muted">
          {t("email")}
        </label>
        <input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="mt-1 w-full rounded border border-line bg-base p-3"
        />
      </div>

      <div>
        <label htmlFor="password" className="block text-sm text-muted">
          {t("password")}
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="mt-1 w-full rounded border border-line bg-base p-3"
        />
        <p className="mt-1 text-xs text-muted">{t("passwordHint")}</p>
      </div>

      {/* Unchecked by default and never bundled with the terms: GDPR consent has
          to be a separate, affirmative act. */}
      <label className="flex items-start gap-3 text-sm text-muted">
        <input
          type="checkbox"
          checked={marketingConsent}
          onChange={(event) => setMarketingConsent(event.target.checked)}
          className="mt-1"
        />
        <span>{t("marketing")}</span>
      </label>

      <TurnstileWidget />

      <button
        type="submit"
        disabled={busy}
        className="w-full rounded bg-accent px-6 py-3 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
      >
        {busy ? t("busy") : t("submit")}
      </button>

      <p className="text-sm text-muted">
        {t("haveAccount")}{" "}
        <Link href="/sign-in" className="text-accent underline">
          {t("signInLink")}
        </Link>
      </p>
    </form>
  );
}
