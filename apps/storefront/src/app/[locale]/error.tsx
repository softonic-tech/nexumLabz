"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { ErrorDetails } from "@/components/error-details";

/**
 * Catches an error thrown by any PAGE or component under `[locale]/`, while
 * `Header`/`Footer`/`CartProvider` (mounted in the layout ABOVE this
 * boundary) stay alive — this is the boundary that will catch the real-world
 * case almost every time a customer hits a client-side crash, since it's the
 * page content that fails, not the shell around it.
 *
 * Sits inside `NextIntlClientProvider` (the layout wraps `{children}`, and
 * this file replaces `{children}` on error), so `useTranslations` works
 * normally here — unlike `global-error.tsx`, which is outside that provider
 * by construction.
 *
 * `reset()` re-renders the segment without a full page reload — correct for
 * a transient failure, but there is no guarantee the underlying cause is
 * gone, so a plain "go home" escape hatch sits beside it.
 */
export default function LocaleError({
  error,
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  const t = useTranslations("errorBoundary");

  useEffect(() => {
    // No error-tracking service exists in this app today — see
    // `error-details.tsx`'s doc comment for why the fix here is a copyable
    // diagnostic block instead of a backend reporter. This console line is
    // the free half of that: still visible to anyone who does have devtools.
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-6 py-24 text-center">
      <h1 className="text-2xl font-semibold text-ink">{t("title")}</h1>
      <p className="mt-3 text-muted">{t("body")}</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => reset()}
          className="rounded bg-accent px-6 py-3 text-sm font-medium text-white transition hover:opacity-90"
        >
          {t("retry")}
        </button>
        <Link
          href="/"
          className="rounded border border-line px-6 py-3 text-sm font-medium text-ink transition hover:border-accent hover:text-accent"
        >
          {t("home")}
        </Link>
      </div>
      <ErrorDetails
        error={error}
        labels={{
          showDetails: t("showDetails"),
          copyDetails: t("copyDetails"),
          copied: t("copied"),
          copyFailed: t("copyFailed"),
        }}
      />
    </div>
  );
}
