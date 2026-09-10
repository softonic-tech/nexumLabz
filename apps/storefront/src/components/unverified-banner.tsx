"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { SESSION_CHANGED_EVENT } from "@/lib/session/session-changed";

/**
 * "Confirm your email" — a PROMPT, and deliberately never a gate.
 *
 * WHY THIS DOES NOT BLOCK ANYTHING. Nothing in the API reads `emailVerifiedAt`
 * to make a decision: an unverified customer can sign in, shop and order today.
 * Adding a gate here would not enforce an existing rule, it would invent a new
 * one and apply it retroactively to every customer who already holds an
 * unverified account — locking out people who have been ordering for months, on
 * the strength of a UI change. If verification is ever to be required, that
 * belongs in the API where the rule can be applied deliberately and with a
 * migration, not in a banner.
 *
 * THE FLAG IS ADVISORY AND MAY BE STALE. It is whatever was cached in the sealed
 * session cookie at the last write, so a customer who verifies in another tab
 * keeps seeing this until their next sign-in or refresh. That is acceptable for
 * a prompt and is exactly why it may not drive anything more than one.
 *
 * IT RESOLVES ON THE CLIENT for the same reason `Header` does: every catalogue
 * route is ISR, so anything per-visitor rendered on the server is baked into
 * HTML that everybody receives. A server-rendered banner would be wrong for
 * every visitor except the one whose render happened to fill the cache.
 */

/**
 * `GET /api/auth/session`, validated at the boundary.
 *
 * NOT `.strict()`, on purpose: `Header` reads `viewer` from this same body and
 * this reads `emailVerified`. Each parses only what it needs, so neither breaks
 * when the other's field is added. `.nullish()` because `null` is the real
 * answer for an anonymous visitor, and an older deployment may not send the key
 * at all — both mean "say nothing".
 */
const sessionResponseSchema = z.object({
  emailVerified: z.boolean().nullish(),
});

export function UnverifiedBanner() {
  const t = useTranslations("common.verifyBanner");

  /**
   * `undefined` is a third state and it is load-bearing: "not asked yet", which
   * is what the cached HTML renders. Collapsing it into `false` would flash the
   * prompt at every visitor — including verified ones and signed-out ones —
   * before correcting itself.
   */
  const [verified, setVerified] = useState<boolean | null | undefined>(undefined);

  const resolve = useCallback(async (signal: AbortSignal): Promise<boolean | null> => {
    const response = await fetch("/api/auth/session", {
      credentials: "same-origin",
      signal,
    });
    if (!response.ok) {
      return null;
    }
    // PARSED, NOT ASSERTED. `response.json()` is typed `any`; a drifted body
    // must degrade to silence rather than render a prompt off a field that no
    // longer means what it did.
    const parsed = sessionResponseSchema.safeParse(await response.json());
    return parsed.success ? parsed.data.emailVerified ?? null : null;
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    const run = (): void => {
      void resolve(controller.signal)
        .then(setVerified)
        // "We could not tell" must render as nothing. A prompt shown on a failed
        // request is a prompt shown to people who do not need it.
        .catch(() => {
          setVerified(null);
        });
    };

    run();

    // Signing in or out changes the answer without unmounting this component —
    // it lives in the layout, which survives client-side navigation — so it has
    // to be told. Same mechanism as `Header`.
    window.addEventListener(SESSION_CHANGED_EVENT, run);

    return () => {
      controller.abort();
      window.removeEventListener(SESSION_CHANGED_EVENT, run);
    };
  }, [resolve]);

  // `undefined` (not asked yet) and `null` (anonymous, or we could not tell) are
  // both silence. Only an explicit `false` is a customer with an unconfirmed
  // address.
  if (verified !== false) {
    return null;
  }

  return (
    <div
      role="status"
      data-testid="unverified-banner"
      className="border-b border-line bg-surface px-6 py-3 text-center text-sm text-ink"
    >
      {t("message")}{" "}
      <Link href="/verify-email" className="text-accent underline">
        {t("action")}
      </Link>
    </div>
  );
}
