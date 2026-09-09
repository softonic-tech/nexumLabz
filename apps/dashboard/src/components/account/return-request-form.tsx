"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { RequestReturnResult } from "@/app/[locale]/(customer)/returns/actions";

/**
 * The "request a return" form.
 *
 * It branches on a translation KEY returned by the server action, never on a
 * server-authored message: the API's text is English written for a log, and the
 * customer gets copy in their own language.
 */
export interface ReturnRequestFormProps {
  readonly onSubmit: (formData: FormData) => Promise<RequestReturnResult>;
}

export function ReturnRequestForm({ onSubmit }: ReturnRequestFormProps) {
  const t = useTranslations("account.returns");
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handle(formData: FormData): Promise<void> {
    setBusy(true);
    setErrorKey(null);
    setDone(false);
    try {
      const result = await onSubmit(formData);
      if (result.ok) {
        setDone(true);
      } else {
        setErrorKey(result.errorKey);
      }
    } catch {
      // A rejected action (network, redeploy mid-submit) must not surface as an
      // unhandled rejection in the console with no feedback on screen.
      setErrorKey("generic");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form action={(formData) => void handle(formData)} className="stack">
      {errorKey !== null && <p role="alert">{t(`errors.${errorKey}`)}</p>}
      {done && <p role="status">{t("submitted")}</p>}

      <label htmlFor="orderNumber">{t("orderNumberLabel")}</label>
      <input id="orderNumber" name="orderNumber" required placeholder="NX-2026-000123" />

      <label htmlFor="reason">{t("reasonLabel")}</label>
      <textarea id="reason" name="reason" required maxLength={500} rows={3} />

      <button type="submit" disabled={busy}>
        {busy ? t("submitting") : t("submit")}
      </button>
    </form>
  );
}
