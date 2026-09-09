"use client";

import { useId, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { z } from "zod";
import type { CurrencyCode, DiscountType } from "@nexum/contracts";
import { minorUnitExponent } from "@nexum/money";
import {
  formatMinorAsInput,
  formatPercentageAsInput,
  formatScaledDecimal,
  parseMajorUnitInput,
  parsePercentageInput,
  type ScaledDecimalError,
} from "@/lib/admin/money-input";
import {
  DEFAULT_CURRENCY,
  createDiscountRequestSchema,
  currencyCodeSchema,
  updateDiscountRequestSchema,
  type AdminDiscount,
  type CreateDiscountRequest,
  type UpdateDiscountRequest,
} from "@/lib/admin/schemas";
import { Field } from "./primitives";

/**
 * Create/edit form for a discount code.
 *
 * THE ONE FACT THAT GOVERNS THIS FILE: `value` is overloaded by `type`.
 * PERCENTAGE stores BASIS POINTS, FIXED_AMOUNT stores MINOR UNITS, FREE_SHIPPING
 * ignores it. The operator types "12.5" or "5.00" in both cases and cannot see
 * the difference, so the conversion is chosen by `type` and runs through
 * `@/lib/admin/money-input` — the same string-arithmetic parser the product form
 * uses for prices, at a different exponent. There is no `* 100` in this file and
 * there must never be one: a float step here misprices a coupon by a factor of
 * ten on values as ordinary as 1.005.
 *
 * IT VALIDATES AGAINST THE SAME SCHEMAS THE ACTION AND THE API USE
 * (`createDiscountRequestSchema` / `updateDiscountRequestSchema`), not a
 * hand-written mirror of them, so a rule cannot drift between the form and the
 * request. Client-side validation is a COURTESY: the server action re-parses and
 * the API parses again with `.strict()`.
 *
 * ERRORS ARE CODES, NOT MESSAGES. `buildDiscountPayload` is pure and returns a
 * member of a CLOSED union per field; the component maps that union onto
 * `admin.discounts.fieldErrors.*` through a total `Record`, so adding a failure
 * mode without deciding what the operator is told is a compile error. It also
 * keeps the builder testable without an intl provider.
 */

/** Every way a field can be wrong. Closed, and each member has a translation. */
export type DiscountFormError =
  | ScaledDecimalError
  | "REQUIRED"
  | "TOO_LONG"
  | "NOT_A_WHOLE_NUMBER"
  | "NOT_POSITIVE"
  | "PERCENTAGE_TOO_HIGH"
  | "INVALID_CURRENCY"
  | "INVALID_DATE"
  | "END_BEFORE_START"
  | "INVALID";

export type DiscountFieldErrors = Readonly<Record<string, DiscountFormError>>;

/** Form-local state. Every field is a string: that is what an input holds. */
export interface DiscountFormValues {
  readonly code: string;
  readonly type: DiscountType;
  /** MAJOR units ("5.00") or PERCENT ("12.5") as typed. Converted on submit. */
  readonly value: string;
  readonly minimumSubtotal: string;
  /** "" means "any currency", which is how the API spells null here. */
  readonly currency: string;
  readonly maxRedemptions: string;
  readonly maxRedemptionsPerCustomer: string;
  readonly stackable: boolean;
  /** `datetime-local` strings, i.e. LOCAL wall-clock. Converted to UTC on submit. */
  readonly startsAt: string;
  readonly endsAt: string;
}

export type DiscountBuildResult =
  | { readonly ok: true; readonly mode: "create"; readonly value: CreateDiscountRequest }
  | { readonly ok: true; readonly mode: "edit"; readonly value: UpdateDiscountRequest }
  | { readonly ok: false; readonly errors: DiscountFieldErrors };

export interface DiscountFormProps {
  /** Absent when creating. Present when editing, and pins the immutable code. */
  readonly discount?: AdminDiscount;
  /** Receives a payload already parsed by the same schema the API will use. */
  readonly onSubmit: (result: {
    readonly mode: "create";
    readonly value: CreateDiscountRequest;
  } | {
    readonly mode: "edit";
    readonly value: UpdateDiscountRequest;
  }) => Promise<void>;
  /** Rendered above the actions — e.g. a translated API failure from the editor. */
  readonly formError?: string | undefined;
}

/**
 * Field-error code → message key, as a TOTAL Record over the closed union.
 *
 * Total on purpose: a new `DiscountFormError` member that nobody has written
 * copy for fails to compile here, rather than rendering a raw code like
 * "NOT_POSITIVE" to an operator.
 */
const FIELD_ERROR_KEYS: Readonly<Record<DiscountFormError, string>> = {
  EMPTY: "fieldErrors.EMPTY",
  NOT_A_NUMBER: "fieldErrors.NOT_A_NUMBER",
  GROUPING_SEPARATOR: "fieldErrors.GROUPING_SEPARATOR",
  NEGATIVE: "fieldErrors.NEGATIVE",
  TOO_MANY_DECIMALS: "fieldErrors.TOO_MANY_DECIMALS",
  TOO_LARGE: "fieldErrors.TOO_LARGE",
  REQUIRED: "fieldErrors.REQUIRED",
  TOO_LONG: "fieldErrors.TOO_LONG",
  NOT_A_WHOLE_NUMBER: "fieldErrors.NOT_A_WHOLE_NUMBER",
  NOT_POSITIVE: "fieldErrors.NOT_POSITIVE",
  PERCENTAGE_TOO_HIGH: "fieldErrors.PERCENTAGE_TOO_HIGH",
  INVALID_CURRENCY: "fieldErrors.INVALID_CURRENCY",
  INVALID_DATE: "fieldErrors.INVALID_DATE",
  END_BEFORE_START: "fieldErrors.END_BEFORE_START",
  INVALID: "fieldErrors.INVALID",
};

const DISCOUNT_TYPES: readonly DiscountType[] = [
  "PERCENTAGE",
  "FIXED_AMOUNT",
  "FREE_SHIPPING",
];

export function DiscountForm({ discount, onSubmit, formError }: DiscountFormProps) {
  const t = useTranslations("admin.discounts");
  const formId = useId();
  const mode = discount === undefined ? "create" : "edit";

  const [values, setValues] = useState<DiscountFormValues>(() =>
    toDiscountFormValues(discount),
  );
  const [errors, setErrors] = useState<DiscountFieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  /** Fallback for a rejecting `onSubmit` the parent did not surface itself. */
  const [submitError, setSubmitError] = useState<string | null>(null);

  function patch(next: Partial<DiscountFormValues>): void {
    setValues((current) => ({ ...current, ...next }));
  }

  function messageFor(field: string): string | undefined {
    const code = errors[field];
    return code === undefined ? undefined : t(FIELD_ERROR_KEYS[code]);
  }

  /** The currency an amount field is entered in. Never null: "" means EUR here. */
  const amountCurrency = resolveCurrency(values.currency) ?? DEFAULT_CURRENCY;

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    const built = buildDiscountPayload(values, mode);
    if (!built.ok) {
      setErrors(built.errors);
      return;
    }

    setErrors({});
    setSubmitError(null);
    setSubmitting(true);
    try {
      // Narrowed rather than cast: the two success shapes differ in `value`, and
      // spreading `built` would carry `ok` into the callback's argument.
      await (built.mode === "create"
        ? onSubmit({ mode: "create", value: built.value })
        : onSubmit({ mode: "edit", value: built.value }));
    } catch {
      // CAUGHT, not re-thrown. `handleSubmit` is an async DOM event handler, so a
      // rejection escaping here becomes an unhandled promise rejection: no error
      // boundary sees it, the operator is shown nothing, and the form looks like
      // it saved. The CAUSE is deliberately discarded — it is an API-authored
      // English string, and rendering it is exactly what the closed-enum rule
      // forbids. The editor already showed the translated version.
      setSubmitError(t("errors.UNKNOWN"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate aria-describedby={`${formId}-error`}>
      <fieldset className="mb-8" disabled={submitting}>
        <legend className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
          {t("form.sectionCode")}
        </legend>

        <Field
          label={t("form.codeLabel")}
          htmlFor={`${formId}-code`}
          hint={mode === "create" ? t("form.codeHint") : t("form.codeImmutableHint")}
          error={messageFor("code")}
        >
          <input
            id={`${formId}-code`}
            name="code"
            value={values.code}
            // Disabled, not merely read-only, and the update schema has no `code`
            // key at all: renaming a live coupon would invalidate every printed
            // card and affiliate link already carrying the old string.
            disabled={mode === "edit"}
            onChange={(event) => patch({ code: event.target.value })}
            className="w-full rounded border border-zinc-300 px-2 py-1.5 font-mono uppercase disabled:bg-zinc-100"
            aria-invalid={errors["code"] !== undefined}
          />
        </Field>

        <Field label={t("form.typeLabel")} htmlFor={`${formId}-type`} error={messageFor("type")}>
          <select
            id={`${formId}-type`}
            name="type"
            value={values.type}
            onChange={(event) => patch({ type: asDiscountType(event.target.value) })}
            className="rounded border border-zinc-300 px-2 py-1.5"
          >
            {DISCOUNT_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`type.${type}`)}
              </option>
            ))}
          </select>
        </Field>

        {values.type === "FREE_SHIPPING" ? (
          <p className="mb-4 text-xs text-zinc-500">{t("form.valueFreeShippingHint")}</p>
        ) : (
          <Field
            label={
              values.type === "PERCENTAGE"
                ? t("form.valueLabelPercentage")
                : t("form.valueLabelAmount", { currency: amountCurrency })
            }
            htmlFor={`${formId}-value`}
            hint={
              values.type === "PERCENTAGE"
                ? t("form.valueHintPercentage")
                : t("form.valueHintAmount")
            }
            error={messageFor("value")}
          >
            <input
              id={`${formId}-value`}
              name="value"
              // `inputMode` rather than `type="number"`: a number input's native
              // spinner and locale coercion fight the string parsing this form
              // depends on, and Safari drops a trailing separator mid-typing.
              inputMode="decimal"
              value={values.value}
              onChange={(event) => patch({ value: event.target.value })}
              className="w-40 rounded border border-zinc-300 px-2 py-1.5 font-mono"
              aria-invalid={errors["value"] !== undefined}
            />
          </Field>
        )}
      </fieldset>

      <fieldset className="mb-8" disabled={submitting}>
        <legend className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
          {t("form.sectionLimits")}
        </legend>

        <Field
          label={t("form.currencyLabel")}
          htmlFor={`${formId}-currency`}
          hint={t("form.currencyHint")}
          error={messageFor("currency")}
        >
          <input
            id={`${formId}-currency`}
            name="currency"
            value={values.currency}
            maxLength={3}
            onChange={(event) => patch({ currency: event.target.value })}
            className="w-24 rounded border border-zinc-300 px-2 py-1.5 font-mono uppercase"
            aria-invalid={errors["currency"] !== undefined}
          />
        </Field>

        <Field
          label={t("form.minimumSubtotalLabel", { currency: amountCurrency })}
          htmlFor={`${formId}-minimum`}
          hint={t("form.minimumSubtotalHint")}
          error={messageFor("minimumSubtotal")}
        >
          <input
            id={`${formId}-minimum`}
            name="minimumSubtotal"
            inputMode="decimal"
            value={values.minimumSubtotal}
            onChange={(event) => patch({ minimumSubtotal: event.target.value })}
            className="w-40 rounded border border-zinc-300 px-2 py-1.5 font-mono"
            aria-invalid={errors["minimumSubtotal"] !== undefined}
          />
        </Field>

        <Field
          label={t("form.maxRedemptionsLabel")}
          htmlFor={`${formId}-max`}
          hint={t("form.maxRedemptionsHint")}
          error={messageFor("maxRedemptions")}
        >
          <input
            id={`${formId}-max`}
            name="maxRedemptions"
            inputMode="numeric"
            value={values.maxRedemptions}
            onChange={(event) => patch({ maxRedemptions: event.target.value })}
            className="w-32 rounded border border-zinc-300 px-2 py-1.5 font-mono"
            aria-invalid={errors["maxRedemptions"] !== undefined}
          />
        </Field>

        <Field
          label={t("form.maxRedemptionsPerCustomerLabel")}
          htmlFor={`${formId}-max-per-customer`}
          hint={t("form.maxRedemptionsPerCustomerHint")}
          error={messageFor("maxRedemptionsPerCustomer")}
        >
          <input
            id={`${formId}-max-per-customer`}
            name="maxRedemptionsPerCustomer"
            inputMode="numeric"
            value={values.maxRedemptionsPerCustomer}
            onChange={(event) =>
              patch({ maxRedemptionsPerCustomer: event.target.value })
            }
            className="w-32 rounded border border-zinc-300 px-2 py-1.5 font-mono"
            aria-invalid={errors["maxRedemptionsPerCustomer"] !== undefined}
          />
        </Field>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={values.stackable}
            onChange={(event) => patch({ stackable: event.target.checked })}
          />
          {t("form.stackableLabel")}
        </label>
      </fieldset>

      <fieldset className="mb-8" disabled={submitting}>
        <legend className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
          {t("form.sectionSchedule")}
        </legend>

        <Field
          label={t("form.startsAtLabel")}
          htmlFor={`${formId}-starts`}
          hint={t("form.scheduleHint")}
          error={messageFor("startsAt")}
        >
          <input
            id={`${formId}-starts`}
            name="startsAt"
            type="datetime-local"
            value={values.startsAt}
            onChange={(event) => patch({ startsAt: event.target.value })}
            className="rounded border border-zinc-300 px-2 py-1.5"
          />
        </Field>

        <Field
          label={t("form.endsAtLabel")}
          htmlFor={`${formId}-ends`}
          error={messageFor("endsAt")}
        >
          <input
            id={`${formId}-ends`}
            name="endsAt"
            type="datetime-local"
            value={values.endsAt}
            onChange={(event) => patch({ endsAt: event.target.value })}
            className="rounded border border-zinc-300 px-2 py-1.5"
          />
        </Field>
      </fieldset>

      {(formError ?? submitError) !== null &&
        (formError ?? submitError) !== undefined && (
          <p
            id={`${formId}-error`}
            role="alert"
            className="mb-4 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-900"
          >
            {formError ?? submitError}
          </p>
        )}

      <button
        type="submit"
        disabled={submitting}
        className="rounded bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        {submitting
          ? t("form.submitting")
          : mode === "create"
            ? t("form.submitCreate")
            : t("form.submitSave")}
      </button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Pure helpers — exported for direct testing.
// ---------------------------------------------------------------------------

/**
 * Turn form strings into a validated request body.
 *
 * Money and percentages are converted FIRST, so a value the operator typed as
 * "12,5,0" produces a message about the value field rather than a NaN the schema
 * reports as "expected number, received nan" against a path nobody can map back
 * to a box on the screen. Everything structural is then left to the SAME schema
 * the action and the API parse with.
 */
export function buildDiscountPayload(
  values: DiscountFormValues,
  mode: "create" | "edit",
): DiscountBuildResult {
  const errors: Record<string, DiscountFormError> = {};

  const code = values.code.trim().toUpperCase();
  if (mode === "create") {
    if (code.length === 0) {
      errors["code"] = "REQUIRED";
    } else if (code.length > 64) {
      errors["code"] = "TOO_LONG";
    }
  }

  // "" is not an error: a discount with no currency applies in every currency,
  // which is how the API spells "unrestricted".
  const currencyRaw = values.currency.trim();
  let currency: CurrencyCode | null = null;
  if (currencyRaw.length > 0) {
    const resolved = resolveCurrency(currencyRaw);
    if (resolved === null) {
      errors["currency"] = "INVALID_CURRENCY";
    } else {
      currency = resolved;
    }
  }

  const amountCurrency = currency ?? DEFAULT_CURRENCY;

  // THE OVERLOAD. A percentage becomes basis points, a fixed amount becomes
  // minor units, and free shipping carries no value at all.
  let value = 0;
  if (values.type === "PERCENTAGE") {
    const parsed = parsePercentageInput(values.value);
    if (parsed.ok) {
      value = parsed.value;
    } else {
      // "TOO_LARGE" here always means "above 10000 basis points", so it gets the
      // message that says what the real limit is rather than a generic one.
      errors["value"] =
        parsed.error === "TOO_LARGE" ? "PERCENTAGE_TOO_HIGH" : parsed.error;
    }
  } else if (values.type === "FIXED_AMOUNT") {
    const parsed = parseMajorUnitInput(values.value, amountCurrency);
    if (parsed.ok) {
      value = parsed.value;
    } else {
      errors["value"] = parsed.error;
    }
  }

  const minimumRaw = values.minimumSubtotal.trim();
  let minimumSubtotal: number | null = null;
  if (minimumRaw.length > 0) {
    const parsed = parseMajorUnitInput(minimumRaw, amountCurrency);
    if (parsed.ok) {
      minimumSubtotal = parsed.value;
    } else {
      errors["minimumSubtotal"] = parsed.error;
    }
  }

  const maxRedemptions = readOptionalPositiveInteger(
    values.maxRedemptions,
    "maxRedemptions",
    errors,
  );
  const maxRedemptionsPerCustomer = readOptionalPositiveInteger(
    values.maxRedemptionsPerCustomer,
    "maxRedemptionsPerCustomer",
    errors,
  );

  const startsAt = readOptionalInstant(values.startsAt, "startsAt", errors);
  const endsAt = readOptionalInstant(values.endsAt, "endsAt", errors);

  // A window that closes before it opens can never be redeemed. The API accepts
  // it, so this is a UX guard rather than a mirrored rule — but a coupon nobody
  // can use is always a typo, and catching it here costs one comparison.
  if (
    startsAt !== null &&
    startsAt !== "invalid" &&
    endsAt !== null &&
    endsAt !== "invalid" &&
    endsAt <= startsAt
  ) {
    errors["endsAt"] = "END_BEFORE_START";
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const shared = {
    type: values.type,
    value,
    minimumSubtotal,
    currency,
    maxRedemptions,
    maxRedemptionsPerCustomer,
    stackable: values.stackable,
    startsAt: startsAt === "invalid" ? null : startsAt,
    endsAt: endsAt === "invalid" ? null : endsAt,
  };

  // Two explicit branches rather than one ternary: the two schemas have
  // different output types, and a single `parsed` binding would widen `data` to
  // their union — which neither result shape accepts.
  if (mode === "create") {
    const parsed = createDiscountRequestSchema.safeParse({ code, ...shared });
    if (!parsed.success) {
      return { ok: false, errors: collectIssues(parsed.error.issues, errors) };
    }
    return { ok: true, mode: "create", value: parsed.data };
  }

  const parsed = updateDiscountRequestSchema.safeParse(shared);
  if (!parsed.success) {
    return { ok: false, errors: collectIssues(parsed.error.issues, errors) };
  }
  return { ok: true, mode: "edit", value: parsed.data };
}

/**
 * Fold zod issues onto field codes.
 *
 * Everything the operator can get wrong is already checked above, so reaching
 * here means the schema caught something the field checks did not — today only
 * the percentage cap. Each issue becomes a CODE, never zod's own message: that
 * message is English written for a developer.
 */
function collectIssues(
  issues: readonly z.ZodIssue[],
  errors: Record<string, DiscountFormError>,
): DiscountFieldErrors {
  for (const issue of issues) {
    const field = issue.path[0];
    const key = typeof field === "string" ? field : "value";
    // First error per field wins: a stack of messages under one input is noise.
    errors[key] ??= key === "value" ? "PERCENTAGE_TOO_HIGH" : "INVALID";
  }
  return errors;
}

/**
 * Seed the form from an existing discount, or from blank defaults.
 *
 * The value round-trips EXACTLY: `formatPercentageAsInput` and
 * `formatMinorAsInput` are the inverses of the parsers above, so saving an
 * untouched form cannot change a coupon's rate by a basis point.
 */
export function toDiscountFormValues(
  discount: AdminDiscount | undefined,
): DiscountFormValues {
  if (discount === undefined) {
    return {
      code: "",
      type: "PERCENTAGE",
      value: "",
      minimumSubtotal: "",
      currency: "",
      maxRedemptions: "",
      maxRedemptionsPerCustomer: "",
      stackable: false,
      startsAt: "",
      endsAt: "",
    };
  }

  const currency = discount.currency ?? DEFAULT_CURRENCY;

  return {
    code: discount.code,
    type: discount.type,
    value:
      discount.type === "PERCENTAGE"
        ? formatPercentageAsInput(discount.value)
        : discount.type === "FIXED_AMOUNT"
          ? formatDiscountAmount(discount.value, currency)
          : "",
    minimumSubtotal:
      discount.minimumSubtotal === null
        ? ""
        : formatMinorAsInput(discount.minimumSubtotal, currency),
    currency: discount.currency ?? "",
    maxRedemptions:
      discount.maxRedemptions === null ? "" : String(discount.maxRedemptions),
    maxRedemptionsPerCustomer:
      discount.maxRedemptionsPerCustomer === null
        ? ""
        : String(discount.maxRedemptionsPerCustomer),
    stackable: discount.stackable,
    startsAt: toDateTimeLocal(discount.startsAt),
    endsAt: toDateTimeLocal(discount.endsAt),
  };
}

/**
 * `value` on a FIXED_AMOUNT discount IS minor units, but the column is not
 * branded `Minor` — two thirds of the rows in it hold basis points instead, and
 * branding those would be a lie the brand exists to prevent. So the display
 * conversion goes through the unbranded `formatScaledDecimal` at the currency's
 * exponent, which is the same arithmetic `formatMinorAsInput` performs.
 */
function formatDiscountAmount(amount: number, currency: CurrencyCode): string {
  return formatScaledDecimal(amount, minorUnitExponent(currency));
}

function resolveCurrency(raw: string): CurrencyCode | null {
  const parsed = currencyCodeSchema.safeParse(raw.trim().toUpperCase());
  return parsed.success ? parsed.data : null;
}

/** `null` = empty (legitimate). Records a code and returns null on a bad value. */
function readOptionalPositiveInteger(
  raw: string,
  field: string,
  errors: Record<string, DiscountFormError>,
): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (!/^\d+$/.test(trimmed)) {
    errors[field] = "NOT_A_WHOLE_NUMBER";
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed)) {
    errors[field] = "NOT_A_WHOLE_NUMBER";
    return null;
  }
  if (parsed <= 0) {
    // The API's schema is `.positive()`, so 0 is a 400 rather than "unlimited".
    // "Unlimited" is the EMPTY field, and saying so beats a round trip.
    errors[field] = "NOT_POSITIVE";
    return null;
  }
  return parsed;
}

/**
 * Read a `datetime-local` value as a UTC instant.
 *
 * `new Date("2026-08-01T10:00")` is parsed in the browser's LOCAL zone, which is
 * what the operator meant: they typed a wall-clock time on their own calendar.
 * `toISOString()` then normalises it to UTC, which is the only thing the API
 * stores. Returning "invalid" rather than throwing keeps a half-typed date from
 * blowing up the submit handler.
 */
function readOptionalInstant(
  raw: string,
  field: string,
  errors: Record<string, DiscountFormError>,
): string | null | "invalid" {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    errors[field] = "INVALID_DATE";
    return "invalid";
  }
  return parsed.toISOString();
}

/** UTC instant → the local wall-clock string a `datetime-local` input holds. */
function toDateTimeLocal(iso: string | null): string {
  if (iso === null) {
    return "";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const pad = (part: number): string => String(part).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

function asDiscountType(value: string): DiscountType {
  // Narrowed rather than cast. A <select> can only emit its own option values,
  // but the DOM types say `string`, and a cast would let a renamed option reach
  // the schema as an invalid enum member with no compile-time warning.
  return value === "FIXED_AMOUNT"
    ? "FIXED_AMOUNT"
    : value === "FREE_SHIPPING"
      ? "FREE_SHIPPING"
      : "PERCENTAGE";
}
