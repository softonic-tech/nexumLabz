"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { Customer, Locale } from "@nexum/contracts";
import type { ApiError, ApiResult } from "@/lib/api/errors";
import type { UpdateProfileRequest } from "@/lib/account";
import {
  FormActions,
  SelectField,
  SubmitButton,
  TextField,
  indexFieldErrors,
} from "./form-field";
import { ErrorState, SuccessNotice } from "./states";

/**
 * Profile editing.
 *
 * The email address is displayed but NOT editable. Changing an email is an
 * identity operation — it must re-verify the new address and invalidate the old
 * one, or an attacker with a borrowed session silently takes ownership of the
 * account. The API's update schema omits the field for the same reason; showing
 * a disabled input with an explanation is more honest than hiding the address
 * the customer is trying to check.
 */

export interface ProfileFormProps {
  readonly customer: Customer;
  readonly onSave: (input: UpdateProfileRequest) => Promise<ApiResult<Customer>>;
}

interface ProfileFormState {
  readonly firstName: string;
  readonly lastName: string;
  readonly phone: string;
  readonly preferredLocale: Locale;
}

function initialState(customer: Customer): ProfileFormState {
  return {
    firstName: customer.firstName ?? "",
    lastName: customer.lastName ?? "",
    phone: customer.phone ?? "",
    preferredLocale: customer.preferredLocale,
  };
}

export function ProfileForm({ customer, onSave }: ProfileFormProps) {
  const t = useTranslations("account.profile");
  const tCommon = useTranslations("account.common");

  const [form, setForm] = useState<ProfileFormState>(() => initialState(customer));
  const [isSaving, setIsSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [localErrors, setLocalErrors] = useState<Readonly<Record<string, string>>>({});

  const update = <K extends keyof ProfileFormState>(
    key: K,
    value: ProfileFormState[K],
  ): void => {
    setForm((current) => ({ ...current, [key]: value }));
    // Any edit clears the previous outcome. Leaving "Saved." on screen while
    // the user types new values tells them their in-progress edits are stored.
    setSaved(false);
  };

  function validate(): Readonly<Record<string, string>> {
    const errors: Record<string, string> = {};
    if (form.firstName.trim() === "") {
      errors.firstName = t("requiredFirstName");
    }
    if (form.lastName.trim() === "") {
      errors.lastName = t("requiredLastName");
    }
    return errors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    const validationErrors = validate();
    setLocalErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setIsSaving(true);
    setError(null);
    setSaved(false);

    const result = await onSave({
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      // An empty phone field means "no phone", which the contract spells as
      // null. Sending "" would store an empty string that then renders as a
      // blank line on every future invoice.
      phone: form.phone.trim() === "" ? null : form.phone.trim(),
      preferredLocale: form.preferredLocale,
    });

    if (result.ok) {
      setSaved(true);
      setForm(initialState(result.data));
    } else {
      setError(result.error);
      setLocalErrors(indexFieldErrors(result.error.fields));
    }

    setIsSaving(false);
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-5">
      {saved ? <SuccessNotice message={t("saved")} /> : null}

      {/* Field-level problems are rendered inline on the offending input; the
          banner carries everything else (conflict, rate limit, server error). */}
      {error === null || error.code === "VALIDATION_FAILED" ? null : (
        <ErrorState error={error} />
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          label={t("firstName")}
          name="firstName"
          value={form.firstName}
          onChange={(value) => update("firstName", value)}
          autoComplete="given-name"
          required
          disabled={isSaving}
          maxLength={80}
          error={localErrors.firstName}
        />
        <TextField
          label={t("lastName")}
          name="lastName"
          value={form.lastName}
          onChange={(value) => update("lastName", value)}
          autoComplete="family-name"
          required
          disabled={isSaving}
          maxLength={80}
          error={localErrors.lastName}
        />
      </div>

      <TextField
        label={t("phone")}
        name="phone"
        type="tel"
        value={form.phone}
        onChange={(value) => update("phone", value)}
        autoComplete="tel"
        disabled={isSaving}
        maxLength={32}
        hint={t("phoneHint")}
        error={localErrors.phone}
      />

      <TextField
        label={t("email")}
        name="email"
        type="email"
        value={customer.email}
        onChange={() => undefined}
        disabled
        hint={t("emailHint")}
      />

      <SelectField<Locale>
        label={t("locale")}
        name="preferredLocale"
        value={form.preferredLocale}
        onChange={(value) => update("preferredLocale", value)}
        disabled={isSaving}
        options={[
          { value: "es", label: t("localeEs") },
          { value: "en", label: t("localeEn") },
        ]}
      />

      <FormActions>
        <SubmitButton
          label={t("save")}
          pendingLabel={tCommon("saving")}
          isPending={isSaving}
        />
      </FormActions>
    </form>
  );
}
