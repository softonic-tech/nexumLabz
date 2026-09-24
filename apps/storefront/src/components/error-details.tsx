"use client";

import { useState } from "react";

/**
 * Diagnostic block shown inside both `[locale]/error.tsx` and
 * `global-error.tsx`.
 *
 * MUST NEVER ITSELF THROW — it renders inside the last line of defense
 * against a client-side crash, so every browser API it touches (clipboard,
 * `window.location`, `navigator.userAgent`) is wrapped defensively. A
 * restricted in-app-browser WebView (the exact environment this exists to
 * help diagnose) is also the kind of environment most likely to make one of
 * those APIs throw or be absent.
 *
 * LABELS ARE PROPS, NOT `useTranslations`. `global-error.tsx` renders OUTSIDE
 * `NextIntlClientProvider` by Next.js's own architecture (it replaces the
 * whole root layout, provider included), so a component this file shares
 * with `global-error.tsx` cannot call the next-intl hook itself — that would
 * throw in exactly the file whose entire job is to never throw. `[locale]/error.tsx`
 * passes real translated strings; `global-error.tsx` passes its own hardcoded
 * bilingual ones.
 *
 * WHY A TEXT BLOCK AND A COPY BUTTON, NOT A BACKEND REPORTER: this app has no
 * error-tracking service wired up, and the people who see this screen are
 * mostly non-technical (a customer, or the client themselves, following a
 * shared link). Giving them one tap that puts the real error text on their
 * clipboard — the same shape of artifact as the screenshot they already know
 * how to send — is what turns the NEXT occurrence into something actionable,
 * without standing up a telemetry pipeline for a bug that has only been
 * reported once.
 */
export interface ErrorDetailsLabels {
  readonly showDetails: string;
  readonly copyDetails: string;
  readonly copied: string;
  readonly copyFailed: string;
}

export function ErrorDetails({
  error,
  labels,
}: {
  readonly error: Error & { digest?: string };
  readonly labels: ErrorDetailsLabels;
}) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  const details = buildDetails(error);

  async function handleCopy(): Promise<void> {
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard) {
        throw new Error("clipboard unavailable");
      }
      await navigator.clipboard.writeText(details);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  return (
    <details className="mt-6 rounded-lg border border-line bg-paper p-4 text-left">
      <summary className="cursor-pointer text-sm text-muted">{labels.showDetails}</summary>
      <div className="mt-3 space-y-3">
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="rounded border border-line px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
        >
          {copyState === "copied" ? labels.copied : labels.copyDetails}
        </button>
        {copyState === "failed" && <p className="text-xs text-muted">{labels.copyFailed}</p>}
        {/* Always visible once expanded, not only when copying fails: people
            send SCREENSHOTS of this screen, and a screenshot of the expanded
            block then carries the URL and digest by itself. */}
        <textarea
          readOnly
          rows={6}
          value={details}
          onFocus={(event) => event.currentTarget.select()}
          className="w-full rounded-lg border border-line bg-base px-3 py-2 font-mono text-xs text-ink"
        />
      </div>
    </details>
  );
}

/** Builds the plain-text diagnostic block. Every field is best-effort. */
function buildDetails(error: Error & { digest?: string }): string {
  const lines: string[] = [];

  lines.push(safe(() => new Date().toISOString()) ?? "unknown timestamp");
  lines.push(safe(() => window.location.href) ?? "unknown URL");
  lines.push(safe(() => navigator.userAgent) ?? "unknown user agent");
  lines.push(`message: ${safe(() => error.message) ?? "(none)"}`);
  if (error.digest !== undefined) {
    lines.push(`digest: ${error.digest}`);
  }

  return lines.join("\n");
}

function safe<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}
