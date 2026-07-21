"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { BffError } from "@/lib/bff/client";

export type AlertTone = "error" | "ok" | "info";

export interface AlertProps {
  readonly tone: AlertTone;
  readonly children: ReactNode;
  /** Quotable support reference. Rendered small, below the message. */
  readonly requestId?: string;
}

/**
 * `role="alert"` on failures only.
 *
 * An assertive live region interrupts a screen reader immediately. That is
 * right for "your password was rejected" and wrong for a confirmation the user
 * will reach by reading on — over-using it trains people to ignore it.
 */
export function Alert({ tone, children, requestId }: AlertProps) {
  const t = useTranslations("errors");

  return (
    <div
      className={`alert alert--${tone}`}
      {...(tone === "error" ? { role: "alert" as const } : { role: "status" as const })}
    >
      {children}
      {requestId === undefined || requestId === "" ? null : (
        <span className="alert__ref">{t("requestId", { id: requestId })}</span>
      )}
    </div>
  );
}

/**
 * Turns a BFF failure into a translated, user-facing alert.
 *
 * The message comes from the CATALOGUE keyed by the machine-readable `code`,
 * not from `error.message`. The API's message is English, written for an
 * operator, and may name internal concepts; a Spanish-default storefront cannot
 * surface it. `VALIDATION_FAILED` is the exception — its field errors are
 * rendered by the individual inputs, so the banner stays generic.
 */
export function ErrorAlert({ error }: { readonly error: BffError }) {
  const t = useTranslations("errors");
  const message = t.has(error.code) ? t(error.code) : t("generic");

  return (
    <Alert tone="error" requestId={error.requestId}>
      {message}
    </Alert>
  );
}
