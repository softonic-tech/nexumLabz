"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { Address, AddressType } from "@nexum/contracts";
import type { ApiError, ApiResult } from "@/lib/api/errors";
import type { CreateAddressRequest } from "@/lib/account";
import {
  CheckboxField,
  FormActions,
  SelectField,
  SubmitButton,
  TextField,
  indexFieldErrors,
} from "./form-field";
import { ErrorState } from "./states";

/**
 * Create/edit form for one address-book entry.
 *
 * The same component serves both operations. They differ only in which callback
 * runs and which title shows: the fields, their validation and their layout are
 * identical, and forking them into `NewAddressForm` and `EditAddressForm` would
 * guarantee the two drift the first time a field is added.
 */

export interface AddressFormProps {
  /** Absent when creating. Present values pre-fill the form when editing. */
  readonly address?: Address;
  readonly onSubmit: (input: CreateAddressRequest) => Promise<ApiResult<Address>>;
  readonly onCancel: () => void;
}

interface AddressFormState {
  readonly type: AddressType;
  readonly firstName: string;
  readonly lastName: string;
  readonly company: string;
  readonly line1: string;
  readonly line2: string;
  readonly city: string;
  readonly region: string;
  readonly postalCode: string;
  readonly countryCode: string;
  readonly phone: string;
  readonly isDefault: boolean;
}

function initialState(address: Address | undefined): AddressFormState {
  return {
    type: address?.type ?? "SHIPPING",
    firstName: address?.firstName ?? "",
    lastName: address?.lastName ?? "",
    company: address?.company ?? "",
    line1: address?.line1 ?? "",
    line2: address?.line2 ?? "",
    city: address?.city ?? "",
    region: address?.region ?? "",
    postalCode: address?.postalCode ?? "",
    // ES rather than blank: this is a Spanish-default EU store, and a required
    // field that starts empty is one more thing to fill in for most customers.
    countryCode: address?.countryCode ?? "ES",
    phone: address?.phone ?? "",
    isDefault: address?.isDefault ?? false,
  };
}

/** Empty optional text becomes null — the contract's spelling of "not provided". */
function orNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export function AddressForm({ address, onSubmit, onCancel }: AddressFormProps) {
  const t = useTranslations("account.addresses");
  const tCommon = useTranslations("account.common");

  const [form, setForm] = useState<AddressFormState>(() => initialState(address));
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Readonly<Record<string, string>>>({});

  const update = <K extends keyof AddressFormState>(
    key: K,
    value: AddressFormState[K],
  ): void => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  function validate(): Readonly<Record<string, string>> {
    const errors: Record<string, string> = {};
    const required: readonly (keyof AddressFormState)[] = [
      "firstName",
      "lastName",
      "line1",
      "city",
      "postalCode",
    ];

    for (const key of required) {
      const value = form[key];
      if (typeof value === "string" && value.trim() === "") {
        errors[key] = t("required");
      }
    }

    // Mirrors the contract's `countryCodeSchema`. Validated here too so the
    // customer gets an instant answer, but the API remains the authority.
    if (!/^[A-Za-z]{2}$/.test(form.countryCode.trim())) {
      errors.countryCode = t("invalidCountry");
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

    const result = await onSubmit({
      type: form.type,
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      company: orNull(form.company),
      line1: form.line1.trim(),
      line2: orNull(form.line2),
      city: form.city.trim(),
      region: orNull(form.region),
      postalCode: form.postalCode.trim(),
      // Uppercased at the boundary so the ISO-3166 column and the UI agree on
      // identity regardless of how the customer typed it.
      countryCode: form.countryCode.trim().toUpperCase(),
      phone: orNull(form.phone),
      isDefault: form.isDefault,
    });

    if (!result.ok) {
      setError(result.error);
      setFieldErrors(indexFieldErrors(result.error.fields));
      setIsSaving(false);
      return;
    }

    // On success the parent closes the form and refreshes the list, so there is
    // deliberately no local success state to leave stale.
    setIsSaving(false);
  }

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      noValidate
      aria-label={address === undefined ? t("formTitleNew") : t("formTitleEdit")}
      className="space-y-5 rounded-lg border border-line p-5"
    >
      <h3 className="text-base font-semibold text-ink">
        {address === undefined ? t("formTitleNew") : t("formTitleEdit")}
      </h3>

      {error === null || error.code === "VALIDATION_FAILED" ? null : (
        <ErrorState error={error} />
      )}

      <SelectField<AddressType>
        label={t("type")}
        name="type"
        value={form.type}
        onChange={(value) => update("type", value)}
        disabled={isSaving}
        options={[
          { value: "SHIPPING", label: t("typeShipping") },
          { value: "BILLING", label: t("typeBilling") },
        ]}
      />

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
          error={fieldErrors.firstName}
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
          error={fieldErrors.lastName}
        />
      </div>

      <TextField
        label={t("company")}
        name="company"
        value={form.company}
        onChange={(value) => update("company", value)}
        autoComplete="organization"
        disabled={isSaving}
        maxLength={120}
        error={fieldErrors.company}
      />

      <TextField
        label={t("line1")}
        name="line1"
        value={form.line1}
        onChange={(value) => update("line1", value)}
        autoComplete="address-line1"
        required
        disabled={isSaving}
        maxLength={200}
        error={fieldErrors.line1}
      />

      <TextField
        label={t("line2")}
        name="line2"
        value={form.line2}
        onChange={(value) => update("line2", value)}
        autoComplete="address-line2"
        disabled={isSaving}
        maxLength={200}
        error={fieldErrors.line2}
      />

      <div className="grid gap-5 sm:grid-cols-3">
        <TextField
          label={t("postalCode")}
          name="postalCode"
          value={form.postalCode}
          onChange={(value) => update("postalCode", value)}
          autoComplete="postal-code"
          required
          disabled={isSaving}
          maxLength={20}
          error={fieldErrors.postalCode}
        />
        <TextField
          label={t("city")}
          name="city"
          value={form.city}
          onChange={(value) => update("city", value)}
          autoComplete="address-level2"
          required
          disabled={isSaving}
          maxLength={120}
          error={fieldErrors.city}
        />
        <TextField
          label={t("region")}
          name="region"
          value={form.region}
          onChange={(value) => update("region", value)}
          autoComplete="address-level1"
          disabled={isSaving}
          maxLength={120}
          error={fieldErrors.region}
        />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          label={t("countryCode")}
          name="countryCode"
          value={form.countryCode}
          onChange={(value) => update("countryCode", value)}
          autoComplete="country"
          required
          disabled={isSaving}
          maxLength={2}
          error={fieldErrors.countryCode}
        />
        <TextField
          label={t("phone")}
          name="phone"
          type="tel"
          value={form.phone}
          onChange={(value) => update("phone", value)}
          autoComplete="tel"
          disabled={isSaving}
          maxLength={32}
          error={fieldErrors.phone}
        />
      </div>

      <CheckboxField
        label={t("isDefault")}
        name="isDefault"
        checked={form.isDefault}
        onChange={(checked) => update("isDefault", checked)}
        disabled={isSaving}
      />

      <FormActions>
        <SubmitButton
          label={tCommon("save")}
          pendingLabel={tCommon("saving")}
          isPending={isSaving}
        />
        <button
          type="button"
          onClick={onCancel}
          disabled={isSaving}
          className="btn btn--ghost"
        >
          {tCommon("cancel")}
        </button>
      </FormActions>
    </form>
  );
}
