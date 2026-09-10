"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { resendVerificationEmail, verifyEmailToken } from "@/lib/api/auth";
import { TurnstileWidget, readTurnstileToken } from "./turnstile-widget";

/**
 * Redeems an email-verification token.
 *
 * THE EMAILED LINK IS A GET TO THIS PAGE; THE PAGE THEN POSTS THE TOKEN. That
 * indirection is the whole point of the component. Mail clients and corporate
 * link scanners prefetch URLs, and the token is SINGLE-USE — a GET that consumed
 * it would be spent by the scanner before the recipient ever clicked, presenting
 * them with "this link has expired" on a link they never opened.
 *
 * A NOTE FOR WHOEVER READS A SUPPORT TICKET ABOUT THIS. The dashboard hosts the
 * same page, and both apps are now candidates for the link. Because the token is
 * single-use, a customer who opens the mail in two places still burns it once
 * and sees the failure state on the second — which is why the auth event names
 * ONE origin (`AuthEventOrigin`) rather than mailing a link that works in both.
 * The resend control below is the recovery path for exactly that case, and it is
 * why the failure state offers it rather than a dead end.
 */

type State = "verifying" | "verified" | "failed" | "missing-token";

export function VerifyEmailPanel() {
  const t = useTranslations("verifyEmail");
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const [state, setState] = useState<State>(
    token === null || token === "" ? "missing-token" : "verifying",
  );

  /**
   * React mounts effects TWICE in development StrictMode. Without this guard the
   * token would be redeemed twice, the second attempt would correctly fail as
   * already-used, and the UI would show an error for a verification that in fact
   * succeeded — a bug that only ever reproduces in development, which is the
   * worst place for it to hide.
   */
  const attempted = useRef(false);

  useEffect(() => {
    if (token === null || token === "" || attempted.current) {
      return;
    }
    attempted.current = true;

    // NO CLEANUP FLAG, AND THAT IS THE POINT — the obvious `let cancelled`
    // pattern is WRONG here and silently breaks the whole page under StrictMode.
    // StrictMode mounts, unmounts and remounts: the first run starts the request
    // and its cleanup sets `cancelled = true`, while the remount is turned away
    // by `attempted` above and never registers a replacement. The one in-flight
    // result is then discarded and the panel sits on "verifying…" forever. It
    // reproduces only in development, which is the worst place for it to hide.
    //
    // Skipping the flag is safe because the redemption happens AT MOST ONCE for
    // the life of this component (that is what `attempted` guarantees), and
    // since React 18 a `setState` on an unmounted component is a no-op rather
    // than a leak or a warning.
    void verifyEmailToken(token)
      .then(() => {
        setState("verified");
      })
      .catch(() => {
        // The API's message is never rendered — it is English written for a log,
        // and it distinguishes "expired" from "already used" in a way a customer
        // cannot act on differently.
        setState("failed");
      });
  }, [token]);

  if (state === "verifying") {
    return (
      <p aria-live="polite" className="rounded border border-line bg-surface p-4 text-sm text-ink">
        {t("verifying")}
      </p>
    );
  }

  if (state === "verified") {
    return (
      <div className="space-y-4">
        <div className="rounded border border-accent/40 bg-accent/10 p-6 text-accent-ink">
          <strong className="mb-1 block">{t("successTitle")}</strong>
          {t("successBody")}
        </div>
        <Link
          href="/sign-in"
          className="inline-block rounded bg-accent px-6 py-3 text-sm font-medium text-white hover:opacity-90"
        >
          {t("goToSignIn")}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/*
        NO TOKEN IS NOT A FAILURE. `UnverifiedBanner` sends people here on
        purpose — its call to action reads "Verify now" — so leading with an
        error headline tells a customer who did exactly what was asked that
        something is broken, while the thing they actually need (a fresh link)
        sits underneath it. A genuinely broken link still carries a token, lands
        in `failed`, and still reads like the error it is.
      */}
      {state === "failed" ? (
        <div className="rounded border border-line bg-surface p-6 text-sm text-ink">
          <strong className="mb-1 block">{t("failureTitle")}</strong>
          {t("failureBody")}
        </div>
      ) : (
        <p className="text-sm text-muted">{t("missingToken")}</p>
      )}
      <ResendVerification />
    </div>
  );
}

type ResendState = "idle" | "sending" | "sent" | "error";

/**
 * The recovery path: a fresh link.
 *
 * NEUTRAL BY CONSTRUCTION. `POST /v1/auth/resend-verification` answers the same
 * 202 for an address that needs verifying, one already verified, and one that
 * has no account at all — so this reports the same sentence in every case. There
 * is deliberately no "no account found" branch: this endpoint is reachable
 * without a session, and a distinguishable answer would make it the account
 * oracle that register was carefully built not to be.
 */
function ResendVerification() {
  const t = useTranslations("verifyEmail");
  const [email, setEmail] = useState("");
  const [state, setState] = useState<ResendState>("idle");

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const turnstileToken = readTurnstileToken(event.currentTarget);
    if (turnstileToken === null) {
      setState("error");
      return;
    }
    setState("sending");
    try {
      await resendVerificationEmail({ email, turnstileToken });
      setState("sent");
    } catch {
      // The only failure worth reporting is "we could not ask" — a transport
      // problem or a rate limit. Nothing here reveals anything about the address.
      setState("error");
    }
  }

  if (state === "sent") {
    return (
      <p role="status" className="rounded border border-accent/40 bg-accent/10 p-4 text-sm text-accent-ink">
        {t("resendDone")}
      </p>
    );
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3" noValidate>
      <h2 className="font-display text-xl text-ink">{t("resendTitle")}</h2>
      <p className="text-sm text-muted">{t("resendLede")}</p>

      {state === "error" && (
        <p role="alert" className="rounded border border-line bg-surface p-3 text-sm text-ink">
          {t("resendError")}
        </p>
      )}

      <div>
        <label htmlFor="resendEmail" className="block text-sm text-muted">
          {t("resendEmail")}
        </label>
        <input
          id="resendEmail"
          name="resendEmail"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="mt-1 w-full rounded border border-line bg-base p-3"
        />
      </div>

      <TurnstileWidget />

      <button
        type="submit"
        disabled={state === "sending"}
        className="rounded bg-accent px-6 py-3 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
      >
        {state === "sending" ? t("resendBusy") : t("resend")}
      </button>
    </form>
  );
}
