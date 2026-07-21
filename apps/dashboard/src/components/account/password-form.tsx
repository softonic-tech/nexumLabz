"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { ApiError, ApiResult } from "@/lib/api/errors";
import type { ChangePasswordRequest } from "@/lib/account";
import { FormActions, SubmitButton, TextField } from "./form-field";
import { ErrorState, SuccessNotice } from "./states";

/** The platform password floor, from the contract's `passwordSchema`. */
const MIN_PASSWORD_LENGTH = 12;

/**
 * Password change.
 *
 * The current password is required even though the user already holds a valid
 * session. That is deliberate: a session can be borrowed (an unlocked laptop, a
 * stolen cookie), and without re-authentication the change-password form is a
 * one-click account takeover that also locks out the real owner. Requiring the
 * old password means an attacker needs the secret they were trying to replace.
 *
 * A successful change signs out every OTHER device (the API revokes all refresh
 * families but keeps this session), which is the behaviour a user changing a
 * password after a scare actually wants. The confirmation says so explicitly,
 * because a silent mass sign-out looks like a bug.
 */

export interface PasswordFormProps {
  readonly onSubmit: (
    input: ChangePasswordRequest,
  ) => Promise<ApiResult<undefined>>;
}

const EMPTY_FORM = {
  currentPassword: "",
  newPassword: "",
  confirmPassword: "",
} as const;

export function PasswordForm({ onSubmit }: PasswordFormProps) {
  const t = useTranslations("account.security");

  const [form, setForm] = useState<{
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }>({ ...EMPTY_FORM });
  const [isSaving, setIsSaving] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Readonly<Record<string, string>>>({});

  const update = (key: keyof typeof EMPTY_FORM, value: string): void => {
    setForm((current) => ({ ...current, [key]: value }));
    setSucceeded(false);
  };

  function validate(): Readonly<Record<string, string>> {
    const errors: Record<string, string> = {};

    if (form.currentPassword === "") {
      errors.currentPassword = t("requiredCurrent");
    }
    if (form.newPassword.length < MIN_PASSWORD_LENGTH) {
      errors.newPassword = t("tooShort");
    }
    // Checked even when the new password is too short: telling the user about
    // both problems at once beats making them submit twice to find the second.
    if (form.confirmPassword !== form.newPassword) {
      errors.confirmPassword = t("mismatch");
    }

    return errors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    const validationErrors = validate();
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setIsSaving(true);
    setError(null);
    setSucceeded(false);

    const result = await onSubmit({
      currentPassword: form.currentPassword,
      newPassword: form.newPassword,
    });

    if (result.ok) {
      setSucceeded(true);
      // Clear the fields on success. Leaving a plaintext password sitting in a
      // form control is an unnecessary window for anyone who walks past next.
      setForm({ ...EMPTY_FORM });
    } else if (result.error.code === "UNAUTHENTICATED" || result.status === 403) {
      // A rejected CURRENT password comes back as an auth failure. Surfacing it
      // on the field is far clearer than a banner saying the session expired —
      // which would be actively misleading, since it has not.
      setFieldErrors({ currentPassword: t("wrongPassword") });
    } else {
      setError(result.error);
    }

    setIsSaving(false);
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-5">
      {succeeded ? <SuccessNotice message={t("success")} /> : null}

      {error === null ? null : <ErrorState error={error} />}

      <TextField
        label={t("currentPassword")}
        name="currentPassword"
        type="password"
        value={form.currentPassword}
        onChange={(value) => update("currentPassword", value)}
        autoComplete="current-password"
        required
        disabled={isSaving}
        error={fieldErrors.currentPassword}
      />

      <TextField
        label={t("newPassword")}
        name="newPassword"
        type="password"
        value={form.newPassword}
        onChange={(value) => update("newPassword", value)}
        autoComplete="new-password"
        required
        disabled={isSaving}
        hint={t("passwordHint")}
        error={fieldErrors.newPassword}
      />

      <TextField
        label={t("confirmPassword")}
        name="confirmPassword"
        type="password"
        value={form.confirmPassword}
        onChange={(value) => update("confirmPassword", value)}
        autoComplete="new-password"
        required
        disabled={isSaving}
        error={fieldErrors.confirmPassword}
      />

      <FormActions>
        <SubmitButton
          label={t("submit")}
          pendingLabel={t("submitting")}
          isPending={isSaving}
        />
      </FormActions>
    </form>
  );
}
