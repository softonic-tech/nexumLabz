"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { notifySessionChanged } from "@/lib/session/session-changed";
import { CSRF_COOKIE_NAME } from "@nexum/session";

/**
 * The header's account control: sign in, or who you are and a way out.
 *
 * A PURE DISPLAY COMPONENT — it receives the viewer as a prop and never reads a
 * session itself. It cannot: the session lives in an httpOnly cookie that only
 * the server can decrypt. `Header` resolves it and passes it down, which keeps
 * the "fetch high, render pure" split the product components use.
 *
 * The fetch moved from the LAYOUT to the header for a reason worth knowing: the
 * catalogue is ISR, so a layout-resolved viewer was baked into HTML shared by
 * every visitor. See `app/api/auth/session/route.ts`.
 */

export interface StoreViewer {
  /** Preferred label. Null when the customer never supplied a first name. */
  readonly firstName: string | null;
  /** Fallback label, and the one thing every account is guaranteed to have. */
  readonly email: string;
}

export interface AccountControlProps {
  readonly viewer: StoreViewer | null;
  /**
   * True while the viewer is still being resolved.
   *
   * A THIRD STATE, distinct from `viewer === null`, because the two mean
   * different things and the wrong one is visible. The catalogue is served from
   * a shared ISR cache, so the identity is fetched after hydration; rendering
   * "Sign in" during that window shows every signed-in customer the exact wrong
   * answer, just briefly. A placeholder of the same footprint says "not yet"
   * without claiming anything and without the row reflowing when the answer
   * arrives.
   */
  readonly pending?: boolean;
  /** Absolute origin of the account dashboard, or null when unconfigured. */
  readonly accountHref: string | null;
  readonly onNavigate?: () => void;
}

/**
 * Reads the double-submit CSRF token.
 *
 * Readable by design: the cookie is deliberately NOT httpOnly precisely so this
 * can echo it into the header. An attacker's page can cause the cookie to be
 * SENT cross-origin but cannot read it to build the matching header.
 */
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

/** First name when there is one, otherwise the local part of the email. */
export function viewerLabel(viewer: StoreViewer): string {
  if (viewer.firstName !== null && viewer.firstName.trim() !== "") {
    return viewer.firstName;
  }
  const local = viewer.email.split("@")[0];
  return local === undefined || local === "" ? viewer.email : local;
}

export function AccountControl({
  viewer,
  pending = false,
  accountHref,
  onNavigate,
}: AccountControlProps) {
  const t = useTranslations("common.account");
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  if (pending) {
    // `aria-hidden` and no text: a screen reader should hear the real control
    // once it exists, not an empty one now. Sized to the sign-in button so the
    // header does not jump when the answer lands.
    return (
      <span
        aria-hidden="true"
        data-testid="account-pending"
        className="btn btn--ghost btn--sm invisible"
      >
        {t("signIn")}
      </span>
    );
  }

  if (viewer === null) {
    return (
      <Link className="btn btn--ghost btn--sm" href="/sign-in" onClick={onNavigate}>
        {t("signIn")}
      </Link>
    );
  }

  async function handleSignOut(): Promise<void> {
    setBusy(true);
    try {
      const token = csrfToken();
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token === null ? {} : { "x-csrf-token": token }),
        },
        body: JSON.stringify({ allDevices: false }),
      });
    } catch {
      // SWALLOWED ON PURPOSE, and the catch is not optional: without it a
      // rejected fetch escapes through `void handleSignOut()` as an unhandled
      // promise rejection. There is also nothing useful to tell the user — the
      // route clears the cookie before it can fail, and the refresh below makes
      // the signed-out state visible either way. Reporting an error next to a
      // control that DID sign them out would be the misleading outcome.
    } finally {
      // Refreshed rather than navigated: the header is rendered by the layout
      // from a server-read cookie, so only a server round trip can make the
      // control reflect the new anonymous state. Also runs when the request
      // FAILED — the route clears the cookie unconditionally, so the UI must not
      // keep claiming the visitor is signed in.
      setBusy(false);
      onNavigate?.();
      // Same reason as sign-in: the header owns this state now and does not
      // remount here. Without this the greeting outlives the session it names.
      notifySessionChanged();
      router.refresh();
    }
  }

  return (
    <span className="flex items-center gap-2">
      <span className="text-sm text-muted" data-testid="account-viewer">
        {t("greeting", { name: viewerLabel(viewer) })}
      </span>
      {/* A PLAIN <a>, not the i18n Link: the dashboard is a SEPARATE Next app on
          its own origin, so this is not a route in this app's tree and the
          router cannot resolve it. Rendered only when an origin is configured —
          an unset NEXT_PUBLIC_ACCOUNT_URL hides the control rather than guessing
          a hostname, because a link to a wrong deployment looks like a working
          one. The session cookie is shared, so the customer lands there already
          signed in rather than at a login form. */}
      {accountHref !== null && (
        <a
          className="btn btn--ghost btn--sm"
          href={accountHref}
          onClick={onNavigate}
          data-testid="account-dashboard-link"
        >
          {t("dashboard")}
        </a>
      )}
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        onClick={() => void handleSignOut()}
        disabled={busy}
      >
        {t("signOut")}
      </button>
    </span>
  );
}
