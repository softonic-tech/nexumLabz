"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { ErrorCode } from "@nexum/contracts";
import { CSRF_COOKIE_NAME } from "@nexum/session";
import { Link, useRouter } from "@/i18n/navigation";
import { notifySessionChanged } from "@/lib/session/session-changed";

/**
 * Storefront sign-in.
 *
 * It posts to this app's OWN route handler, not to the API. That is the one
 * place the storefront deviates from talking to the API directly, and it is
 * deliberate: `POST /v1/auth/login` returns a token pair whose contract says it
 * "must never be forwarded to a browser". The handler keeps the pair in a sealed
 * httpOnly cookie and answers with the customer only.
 *
 * THREE STAGES: email, then password, then — if the account has TOTP enrolled —
 * the code. The API is stateless between the last two, so the credentials are
 * re-sent with the code; nothing is stored between legs beyond this component's
 * state, and no session exists until the final one succeeds.
 *
 * STAGE ONE MAKES NO NETWORK CALL, AND THAT IS THE WHOLE POINT OF SPLITTING IT.
 * The email step is pure client state. The obvious "look up the address and
 * decide what to show next" is exactly the account-existence oracle that the
 * API's identical `invalidCredentials()` for both "no such account" and "wrong
 * password" — and the dummy scrypt burn that equalises the timing behind it —
 * exist to remove. It would be a shame to hand it back from the client for the
 * sake of a nicer screen. The stage buys layout and an obvious place for the
 * email-code affordance, and buys the attacker nothing.
 */

type Stage = "email" | "credentials" | "two-factor";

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

function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && value in SIGN_IN_ERROR_KEY;
}

/** The double-submit token. Readable by design — see the cookie's own comment. */
function csrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie
    .split(";")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${CSRF_COOKIE_NAME}=`));
  return match === undefined ? null : decodeURIComponent(match.slice(CSRF_COOKIE_NAME.length + 1));
}

export function SignInForm() {
  const t = useTranslations("signIn");
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [stage, setStage] = useState<Stage>("email");
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);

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

    try {
      const token = csrfToken();
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token === null ? {} : { "x-csrf-token": token }),
        },
        body: JSON.stringify({
          email,
          password,
          ...(stage === "two-factor" && totpCode !== "" ? { totpCode } : {}),
        }),
      });

      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        const code =
          typeof payload === "object" && payload !== null && "error" in payload
            ? (payload as { error?: { code?: unknown } }).error?.code
            : undefined;
        setErrorKey(isErrorCode(code) ? SIGN_IN_ERROR_KEY[code] : "generic");
        return;
      }

      const requiresTwoFactor =
        typeof payload === "object" && payload !== null && "requiresTwoFactor" in payload
          ? (payload as { requiresTwoFactor?: unknown }).requiresTwoFactor === true
          : false;

      if (requiresTwoFactor) {
        setStage("two-factor");
        return;
      }

      // The header resolves the viewer on the CLIENT (the catalogue is cached,
      // so a server-rendered identity would be shared by every visitor) and it
      // lives in the layout, which survives this navigation. `router.refresh()`
      // re-renders server components and cannot reset it, so it is told directly.
      notifySessionChanged();
      router.push("/");
      router.refresh();
    } catch {
      setErrorKey("generic");
    } finally {
      setBusy(false);
    }
  }

  /** Back to stage one. The password is dropped rather than kept for a retry. */
  function changeEmail(): void {
    setPassword("");
    setTotpCode("");
    setErrorKey(null);
    setStage("email");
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

      {stage === "credentials" && (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-sm text-muted">{t("usingEmail", { email })}</p>
            {/* type="button": inside a form, the default is submit, and this
                would sign the customer in instead of taking them back. */}
            <button
              type="button"
              onClick={changeEmail}
              className="text-sm text-accent underline"
            >
              {t("changeEmail")}
            </button>
          </div>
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
        </>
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

      <button
        type="submit"
        disabled={busy}
        className="w-full rounded bg-accent px-6 py-3 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
      >
        {stage === "email" ? t("continue") : busy ? t("busy") : t("submit")}
      </button>

      {stage === "credentials" && (
        /* DISABLED, NOT ABSENT, and not a live control either. The email-OTP
           endpoints land in a later wave; a button that 404s reads as a broken
           product, while a hidden one means this has to be designed again from
           scratch when they arrive. Disabled with copy says "not yet" — and
           `disabled` is what keeps it out of the tab order and off a screen
           reader's list of things you can do. */
        <p className="text-center text-sm">
          <button
            type="button"
            disabled
            className="text-accent underline disabled:no-underline disabled:opacity-50"
          >
            {t("emailCode")}
          </button>{" "}
          <span className="text-muted">{t("emailCodeSoon")}</span>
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
