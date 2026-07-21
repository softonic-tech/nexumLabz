"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { ApiError } from "@/lib/api/errors";

/**
 * The states every data-backed view owes its user: loading, empty, failed and
 * succeeded. They live together because they are one decision, not four — a view
 * that renders data must say what it is doing in every case, and keeping them in
 * one file makes an omission obvious in review.
 *
 * Styled with the shell's `.alert` classes so a failure here looks identical to
 * a failure on the sign-in screen.
 */

export interface EmptyStateProps {
  readonly title: string;
  readonly body: string;
  readonly action?: ReactNode;
}

export function EmptyState({ title, body, action }: EmptyStateProps) {
  return (
    <div className="rounded-[var(--radius)] border border-dashed border-line px-6 py-12 text-center">
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-muted">{body}</p>
      {action === undefined ? null : <div className="mt-5">{action}</div>}
    </div>
  );
}

export interface ErrorStateProps {
  /**
   * Always a well-formed `ApiError` — the shared client synthesises one even for
   * failures that never reached the API (DNS, TLS, a proxy's HTML 502), so this
   * component never has to ask "is this an envelope or a network error?".
   */
  readonly error: ApiError;
  readonly onRetry?: () => void;
}

export function ErrorState({ error, onRetry }: ErrorStateProps) {
  const t = useTranslations("account.common");

  const isAuthFailure = error.code === "UNAUTHENTICATED";
  const title = isAuthFailure ? t("sessionExpiredTitle") : t("errorTitle");

  // An UNAUTHENTICATED message from the API is written for developers
  // ("missing bearer token"); the customer needs to be told to sign in again.
  const body = isAuthFailure ? t("sessionExpiredBody") : error.message;

  return (
    <div role="alert" className="alert alert--error">
      <strong className="block font-semibold">{title}</strong>
      <span className="mt-0.5 block">{body}</span>

      {/* Empty for failures that never reached the API, where there is no id to
          quote — "Support reference:" with nothing after it is worse than
          showing nothing at all. */}
      {error.requestId === "" ? null : (
        <span className="alert__ref">
          {t("requestId", { requestId: error.requestId })}
        </span>
      )}

      {onRetry === undefined ? null : (
        <button type="button" onClick={onRetry} className="btn btn--ghost btn--sm mt-3">
          {t("retry")}
        </button>
      )}
    </div>
  );
}

export interface LoadingRowsProps {
  readonly rows?: number;
  readonly label?: string;
}

/**
 * A skeleton, announced to assistive technology.
 *
 * The visual bars are `aria-hidden`; the status message is what a screen reader
 * gets. A skeleton with no announcement reads as an empty page, which is
 * indistinguishable from "you have no orders" — the exact confusion this whole
 * component set exists to prevent.
 */
export function LoadingRows({ rows = 3, label }: LoadingRowsProps) {
  const t = useTranslations("account.common");

  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <span className="sr-only">{label ?? t("loading")}</span>
      {Array.from({ length: rows }, (_unused, index) => (
        <div
          key={index}
          aria-hidden="true"
          className="h-14 animate-pulse rounded-[var(--radius-sm)] bg-surface"
        />
      ))}
    </div>
  );
}

export interface SuccessNoticeProps {
  readonly message: string;
}

/**
 * `role="status"`, not `role="alert"`: a save confirmation is polite
 * information, and an assertive live region would interrupt a screen-reader
 * user mid-sentence to deliver good news.
 */
export function SuccessNotice({ message }: SuccessNoticeProps) {
  return (
    <p role="status" className="alert alert--ok">
      {message}
    </p>
  );
}
