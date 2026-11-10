"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { ErrorCode } from "@nexum/contracts";
import { CSRF_COOKIE_NAME } from "@nexum/session";
import { Link, useRouter } from "@/i18n/navigation";
import { isApiError } from "@/lib/api";
import { requestLoginCode } from "@/lib/api/auth";
import { notifySessionChanged } from "@/lib/session/session-changed";
import { trackAccountEvent } from "@/lib/analytics/trackers";
import { TurnstileWidget, readTurnstileToken, resetTurnstile } from "./turnstile-widget";

/**
 * Storefront sign-in.
 *
 * TWO WAYS IN, AND THEY GO TO DIFFERENT PLACES ON PURPOSE.
 *
 * 1. PASSWORD, and 2. A CODE MAILED TO THE ADDRESS. Both finish at one of this
 *    app's OWN route handlers, not at the API, because both final legs return a
 *    token pair whose contract says it "must never be forwarded to a browser".
 *    The handlers keep the pair in a sealed httpOnly cookie and answer with the
 *    customer only.
 *
 * THE ONE CALL THAT GOES STRAIGHT TO THE API is asking for the code: it carries
 * no token material, so it does not meet the bar for a route handler. That bar
 * is the whole reason — NOT throttling. `lib/api/contact.ts` argues from a
 * socket-keyed `ThrottleGuard` that the auth routes simply do not have; this
 * endpoint's budget is keyed on the email in the body.
 *
 * STAGES: email, then either a password or a mailed code, then — if the account
 * has TOTP enrolled — the authenticator code. The API is STATELESS between the
 * last two in both flows, so the first factor is re-sent alongside the second;
 * nothing is stored between legs beyond this component's state, and no session
 * exists until the final one succeeds.
 *
 * STAGE ONE MAKES NO NETWORK CALL, AND THAT IS THE WHOLE POINT OF SPLITTING IT.
 * The email step is pure client state. The obvious "look up the address and
 * decide what to show next" is exactly the account-existence oracle that the
 * API's identical `invalidCredentials()` for both "no such account" and "wrong
 * password" — and the dummy scrypt burn that equalises the timing behind it —
 * exist to remove. It would be a shame to hand it back from the client for the
 * sake of a nicer screen. The stage buys layout and an obvious place for the
 * email-code affordance, and buys the attacker nothing.
 *
 * THE SAME PROPERTY GOVERNS EVERY WORD ON THE CODE SCREEN. `login-code/request`
 * answers an identical 202 for an address with an account and one without, and
 * burns comparable work either way. So the copy says "if that address has an
 * account, we have sent a code" — and there is no branch, in code or in
 * catalogue, that could say anything else. A key like `errors.noAccount` would
 * rebuild the oracle in Spanish while passing every other test in this repo.
 */

type Stage = "email" | "credentials" | "login-code" | "two-factor";

/**
 * Which first factor the two-factor stage is completing.
 *
 * The TOTP screen is identical for both flows, but the request it produces is
 * not: one re-sends the password, the other re-sends the mailed code, and they
 * go to different endpoints. Tracking it explicitly beats inferring it from
 * "is `loginCode` non-empty", which is true for a reason that could change.
 */
type FirstFactor = "password" | "loginCode";

/**
 * API error codes mapped to a key under `signIn.errors`.
 *
 * A total `Record` over the CLOSED enum, so a new error code is a COMPILE error
 * here rather than a blank alert in front of a customer. The API's own message
 * is never rendered — it is English written for a log, and for the credentials
 * failure it is deliberately identical for "no such account" and "wrong
 * password" so as not to leak which accounts exist.
 *
 * EXPORTED FOR THE i18n GATE. These keys are read back through a template
 * literal (`t(\`errors.${errorKey}\`)`), which no static scan can resolve — so
 * `src/i18n/messages.test.ts` walks this map and asserts every value exists in
 * both catalogues. Without that, a key present here and missing from the JSON
 * renders its own path to a customer at the moment they are locked out.
 */
export const SIGN_IN_ERROR_KEY = {
  UNAUTHENTICATED: "credentials",
  VALIDATION_FAILED: "credentials",
  FORBIDDEN: "forbidden",
  RATE_LIMITED: "rateLimited",
  NOT_FOUND: "generic",
  CONFLICT: "generic",
  OUT_OF_STOCK: "generic",
  PRICE_CHANGED: "generic",
  PAYMENT_FAILED: "generic",
  ILLEGAL_STATE_TRANSITION: "generic",
  IDEMPOTENCY_KEY_REUSED: "generic",
  INTERNAL_ERROR: "generic",
} as const satisfies Record<ErrorCode, string>;

/**
 * The same map for the EMAILED-CODE flow, and it is a separate one for a reason
 * that is about meaning rather than structure.
 *
 * A customer redeeming a mailed code has typed no password, so telling them
 * "incorrect email or password" is both wrong and confusing. What matters more
 * is what this map CANNOT express: the API answers a bad code, an expired code,
 * an exhausted code and an unknown account with the IDENTICAL 401, so all four
 * arrive here as `UNAUTHENTICATED` and render one sentence. There is nowhere to
 * put a distinction, which is the point — a UI that told them apart would be an
 * account-existence oracle rebuilt on the client.
 *
 * `FORBIDDEN` is the one distinct case and it leaks nothing: the API only
 * reaches it for a privileged account with no second factor enrolled, AFTER the
 * mailed code has already been verified. Reaching it requires mailbox control.
 */
export const SIGN_IN_CODE_ERROR_KEY = {
  UNAUTHENTICATED: "code",
  VALIDATION_FAILED: "code",
  NOT_FOUND: "code",
  FORBIDDEN: "forbidden",
  RATE_LIMITED: "rateLimited",
  CONFLICT: "generic",
  OUT_OF_STOCK: "generic",
  PRICE_CHANGED: "generic",
  PAYMENT_FAILED: "generic",
  ILLEGAL_STATE_TRANSITION: "generic",
  IDEMPOTENCY_KEY_REUSED: "generic",
  INTERNAL_ERROR: "generic",
} as const satisfies Record<ErrorCode, string>;

/**
 * The REQUEST leg's own map, and it must not borrow the verify leg's.
 *
 * Two of that map's entries are actively wrong here. `UNAUTHENTICATED` /
 * `VALIDATION_FAILED` mean "that code is wrong" — copy about a code the customer
 * has not been given yet — and the likeliest cause of a rejection on THIS leg is
 * the captcha, which is the one thing they can act on. `NOT_FOUND` would speak
 * about an account whose existence this leg is engineered never to reveal.
 */
const SIGN_IN_REQUEST_ERROR_KEY = {
  VALIDATION_FAILED: "captcha",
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

function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && value in SIGN_IN_ERROR_KEY;
}

/** The double-submit token. Readable by design — see the cookie's own comment. */
function csrfToken(): string | null {
  if (typeof document === "undefined") return null;
  try {
    const match = document.cookie
      .split(";")
      .map((entry) => entry.trim())
      .find((entry) => entry.startsWith(`${CSRF_COOKIE_NAME}=`));
    return match === undefined ? null : decodeURIComponent(match.slice(CSRF_COOKIE_NAME.length + 1));
  } catch {
    // A restricted in-app-browser WebView can throw a SecurityError on
    // `document.cookie` access — reads exactly like the cookie is absent.
    return null;
  }
}

export function SignInForm() {
  const t = useTranslations("signIn");
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginCode, setLoginCode] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [stage, setStage] = useState<Stage>("email");
  const [firstFactor, setFirstFactor] = useState<FirstFactor>("password");
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  /** True once the mailed code — not the password — is the credential in play. */
  const usingCode = stage === "login-code" || (stage === "two-factor" && firstFactor === "loginCode");

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    // Stage one: advance locally. No request, by design — see the note above.
    if (stage === "email") {
      setStage("credentials");
      setErrorKey(null);
      return;
    }

    setBusy(true);
    setErrorKey(null);

    // The second factor re-sends the FIRST one, because the API keeps nothing
    // between the legs: it deliberately does not consume the mailed code when it
    // answers the challenge, and it never held the password at all.
    const secondFactor = stage === "two-factor" && totpCode !== "" ? { totpCode } : {};

    try {
      const token = csrfToken();
      const response = await fetch(usingCode ? "/api/auth/otp/verify" : "/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token === null ? {} : { "x-csrf-token": token }),
        },
        body: JSON.stringify(
          usingCode ? { email, loginCode, ...secondFactor } : { email, password, ...secondFactor },
        ),
      });

      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        const code =
          typeof payload === "object" && payload !== null && "error" in payload
            ? (payload as { error?: { code?: unknown } }).error?.code
            : undefined;
        const map = usingCode ? SIGN_IN_CODE_ERROR_KEY : SIGN_IN_ERROR_KEY;
        setErrorKey(isErrorCode(code) ? map[code] : "generic");
        return;
      }

      const requiresTwoFactor =
        typeof payload === "object" && payload !== null && "requiresTwoFactor" in payload
          ? (payload as { requiresTwoFactor?: unknown }).requiresTwoFactor === true
          : false;

      if (requiresTwoFactor) {
        setFirstFactor(usingCode ? "loginCode" : "password");
        setStage("two-factor");
        return;
      }

      // The header resolves the viewer on the CLIENT (the catalogue is cached,
      // so a server-rendered identity would be shared by every visitor) and it
      // lives in the layout, which survives this navigation. `router.refresh()`
      // re-renders server components and cannot reset it, so it is told directly.
      // Signed in for real: past any second factor, the session cookie set.
      trackAccountEvent({ name: "login", method: usingCode ? "email_code" : "password" });
      notifySessionChanged();
      router.push("/");
      router.refresh();
    } catch {
      setErrorKey("generic");
    } finally {
      setBusy(false);
    }
  }

  /**
   * Ask the API to mail a sign-in code, and move to the screen that collects it.
   *
   * IT ADVANCES ON THE NEUTRAL 202 AND ON NOTHING ELSE. The API answers
   * identically for an address with an account and one without, so there is no
   * outcome here that varies by address — which is exactly why the next screen's
   * copy is conditional-free.
   */
  async function requestCode(form: HTMLFormElement | null): Promise<void> {
    // Read BEFORE any await: the form element is only reliably in hand
    // synchronously. A null form is unreachable for a button inside one, and
    // folds into the same refusal rather than a silent no-op.
    const turnstileToken = form === null ? null : readTurnstileToken(form);
    if (turnstileToken === null) {
      // The widget is configured but produced nothing — a stale build without
      // the site key inlined, a blocked Cloudflare script, or simply not solved
      // yet. Posting anyway earns a "Bot verification failed" the customer
      // cannot act on and which blames their form.
      setErrorKey("captcha");
      return;
    }

    setSending(true);
    setErrorKey(null);

    try {
      await requestLoginCode({ email, turnstileToken });
      setLoginCode("");
      setStage("login-code");
    } catch (cause) {
      setErrorKey(
        isApiError(cause) && cause.code !== null
          ? SIGN_IN_REQUEST_ERROR_KEY[cause.code]
          : "generic",
      );
    } finally {
      // THE TOKEN JUST SPENT CANNOT BE SPENT AGAIN. Without this, "send another
      // code" replays it, Cloudflare answers `timeout-or-duplicate`, and the
      // customer is told something is wrong with a code they never received.
      resetTurnstile();
      setSending(false);
    }
  }

  /** Back to stage one. Every credential is dropped rather than kept for a retry. */
  function changeEmail(): void {
    setPassword("");
    setLoginCode("");
    setTotpCode("");
    setErrorKey(null);
    setStage("email");
  }

  /** Back to the password, keeping the address. The mailed code is discarded. */
  function usePassword(): void {
    setLoginCode("");
    setTotpCode("");
    setErrorKey(null);
    setStage("credentials");
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="mt-8 space-y-4">
      {errorKey !== null && (
        <p role="alert" className="rounded border border-line bg-surface p-3 text-sm text-ink">
          {t(`errors.${errorKey}`)}
        </p>
      )}

      {stage === "email" && (
        <>
          <p className="text-sm text-muted">{t("emailLede")}</p>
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
              autoFocus
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1 w-full rounded border border-line bg-base p-3"
            />
          </div>
        </>
      )}

      {(stage === "credentials" || stage === "login-code") && (
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm text-muted">{t("usingEmail", { email })}</p>
          {/* type="button": inside a form, the default is submit, and this
              would sign the customer in instead of taking them back. */}
          <button type="button" onClick={changeEmail} className="text-sm text-accent underline">
            {t("changeEmail")}
          </button>
        </div>
      )}

      {stage === "credentials" && (
        <div>
          <label htmlFor="password" className="block text-sm text-muted">
            {t("password")}
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-1 w-full rounded border border-line bg-base p-3"
          />
        </div>
      )}

      {stage === "login-code" && (
        <div>
          {/* NO CONDITIONAL COPY HERE, EVER. This sentence must read the same for
              an address with an account and one without; the API took care to
              answer identically, and a UI that did otherwise would give the
              answer away. */}
          <p className="text-sm text-muted">{t("codeLede")}</p>
          <label htmlFor="loginCode" className="mt-3 block text-sm text-muted">
            {t("codeLabel")}
          </label>
          <input
            id="loginCode"
            name="loginCode"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            autoFocus
            value={loginCode}
            onChange={(event) => setLoginCode(event.target.value)}
            className="mt-1 w-full rounded border border-line bg-base p-3 font-mono"
          />
        </div>
      )}

      {stage === "two-factor" && (
        <div>
          <p className="text-sm text-muted">{t("twoFactorLede")}</p>
          <label htmlFor="totpCode" className="mt-3 block text-sm text-muted">
            {t("totpLabel")}
          </label>
          <input
            id="totpCode"
            name="totpCode"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            value={totpCode}
            onChange={(event) => setTotpCode(event.target.value)}
            className="mt-1 w-full rounded border border-line bg-base p-3 font-mono"
          />
        </div>
      )}

      {/* MOUNTED ONCE, FOR THE LIFE OF THE FORM, AND NOT INSIDE A STAGE.
          `TurnstileWidget` renders explicitly and removes its widget on
          unmount, so a widget mounted per stage WOULD come back — but as a
          fresh, unsolved challenge each time, discarding the token the
          customer just earned and making them solve again between stages. */}
      <TurnstileWidget />

      <button
        type="submit"
        disabled={busy || sending}
        className="w-full rounded bg-accent px-6 py-3 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
      >
        {stage === "email" ? t("continue") : busy ? t("busy") : t("submit")}
      </button>

      {stage === "credentials" && (
        <p className="text-center text-sm">
          <button
            type="button"
            disabled={sending || busy}
            onClick={(event) => void requestCode(event.currentTarget.form)}
            className="text-accent underline disabled:no-underline disabled:opacity-50"
          >
            {sending ? t("sendingCode") : t("emailCode")}
          </button>
        </p>
      )}

      {stage === "login-code" && (
        <p className="flex items-baseline justify-between gap-3 text-sm">
          <button
            type="button"
            disabled={sending || busy}
            onClick={(event) => void requestCode(event.currentTarget.form)}
            className="text-accent underline disabled:no-underline disabled:opacity-50"
          >
            {sending ? t("sendingCode") : t("resendCode")}
          </button>
          <button type="button" onClick={usePassword} className="text-accent underline">
            {t("usePassword")}
          </button>
        </p>
      )}

      <p className="text-sm text-muted">
        {t("noAccount")}{" "}
        <Link href="/sign-up" className="text-accent underline">
          {t("createAccount")}
        </Link>
      </p>
    </form>
  );
}
