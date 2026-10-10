"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  createCertificateSchema,
  updateCertificateSchema,
  type AdminCertificate,
  type CreateCertificate,
  type UpdateCertificate,
} from "@nexum/contracts";
import type { z } from "zod";

import { Button, buttonClassName } from "@/components/ui/button";
import { PopupButton, TextField, type PopupButtonOption } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Checkbox } from "@/components/ui/toggle";
import { Link } from "@/i18n/navigation";
import type { CertificateProductOption } from "@/lib/admin/certificate-products";

/**
 * Create/edit form for a certificate of analysis. `affiliate-form.tsx`'s shape:
 * a pure, exported payload builder validated against the SAME schemas the
 * action and the API use, and a TOTAL field-error `Record` over a closed union.
 *
 * "Publicado" is a CHECKBOX saved with the form, not the auto-saving `Switch` —
 * the same reasoning `ProductCoaField` gives: a Save-button form must not hide
 * a control that commits on flip. The list carries the one-flip switch.
 *
 * Every optional text field left blank is sent as `null`, so clearing a box on
 * the edit page really clears the stored value.
 */
export type CertificateFormError =
  | "REQUIRED"
  | "TOO_LONG"
  | "INVALID_PURITY"
  | "INVALID_URL"
  | "INVALID_SORT_ORDER"
  | "INVALID";

export type CertificateFieldErrors = Readonly<Record<string, CertificateFormError>>;

/** Form-local state. Strings, because that is what an input holds. */
export interface CertificateFormValues {
  readonly sample: string;
  /** "" means no linked product. */
  readonly productId: string;
  readonly lotCode: string;
  readonly purity: string;
  readonly laboratory: string;
  readonly verificationKey: string;
  readonly verificationUrl: string;
  readonly published: boolean;
  readonly sortOrder: string;
}

export type { CertificateProductOption };

export type CertificateBuildResult =
  | { readonly ok: true; readonly mode: "create"; readonly value: CreateCertificate }
  | { readonly ok: true; readonly mode: "edit"; readonly value: UpdateCertificate }
  | { readonly ok: false; readonly errors: CertificateFieldErrors };

export type CertificateSubmission =
  | { readonly mode: "create"; readonly value: CreateCertificate }
  | { readonly mode: "edit"; readonly value: UpdateCertificate };

export interface CertificateFormProps {
  /** Absent when creating. */
  readonly certificate?: AdminCertificate;
  /**
   * The product picker's options. UNDEFINED when the product list could not be
   * loaded: the picker is hidden and `productId` is left out of the payload,
   * so a save never silently unlinks a product because of a fetch blip.
   */
  readonly products?: readonly CertificateProductOption[];
  readonly onSubmit: (submission: CertificateSubmission) => Promise<void>;
  readonly formError?: string | undefined;
  readonly dangerAction?: ReactNode;
  readonly cancelHref?: string;
}

const FIELD_ERROR_KEYS: Readonly<Record<CertificateFormError, string>> = {
  REQUIRED: "fieldErrors.REQUIRED",
  TOO_LONG: "fieldErrors.TOO_LONG",
  INVALID_PURITY: "fieldErrors.INVALID_PURITY",
  INVALID_URL: "fieldErrors.INVALID_URL",
  INVALID_SORT_ORDER: "fieldErrors.INVALID_SORT_ORDER",
  INVALID: "fieldErrors.INVALID",
};

const LEGEND_CLASS =
  "mb-2 p-0 text-[11px] font-semibold tracking-[0.06em] text-[var(--label-secondary)] uppercase";

/** The contract's own ceilings, repeated as `maxLength` and as the builder's checks. */
const LIMITS = {
  sample: 120,
  lotCode: 64,
  laboratory: 80,
  verificationKey: 64,
  verificationUrl: 512,
} as const;

const MAX_SORT_ORDER = 100_000;

export function CertificateForm({
  certificate,
  products,
  onSubmit,
  formError,
  dangerAction,
  cancelHref,
}: CertificateFormProps) {
  const t = useTranslations("admin.certificates");
  const formId = useId();
  const mode = certificate === undefined ? "create" : "edit";

  const [values, setValues] = useState<CertificateFormValues>(() =>
    toCertificateFormValues(certificate),
  );
  const [errors, setErrors] = useState<CertificateFieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  function patch(next: Partial<CertificateFormValues>): void {
    setValues((current) => ({ ...current, ...next }));
  }

  function errorProp(field: string): { readonly error?: string } {
    const code = errors[field];
    return code === undefined ? {} : { error: t(FIELD_ERROR_KEYS[code]) };
  }

  // A linked product the picker's list does not contain (archived, or beyond
  // the first page) still needs an option, or the native select would show
  // the first entry while the form kept the old id.
  const linkedMissing =
    values.productId !== "" &&
    products !== undefined &&
    !products.some((product) => product.id === values.productId);
  const productOptions: readonly PopupButtonOption<string>[] = [
    { value: "", label: t("form.productNone") },
    ...(linkedMissing ? [{ value: values.productId, label: t("form.productUnknown") }] : []),
    ...(products ?? []).map((product) => ({ value: product.id, label: product.name })),
  ];

  const formMessage = formError ?? submitError ?? undefined;

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    const built = buildCertificatePayload(values, mode, { includeProduct: products !== undefined });
    if (!built.ok) {
      setErrors(built.errors);
      return;
    }

    setErrors({});
    setSubmitError(null);
    setSubmitting(true);
    try {
      await (built.mode === "create"
        ? onSubmit({ mode: "create", value: built.value })
        : onSubmit({ mode: "edit", value: built.value }));
    } catch {
      // Caught, not re-thrown — same reasoning as `affiliate-form.tsx`.
      setSubmitError(t("errors.UNKNOWN"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      aria-describedby={`${formId}-error`}
      className="grid gap-[var(--card-p)]"
    >
      <fieldset className="m-0 min-w-0 border-0 p-0" disabled={submitting}>
        <legend className={LEGEND_CLASS}>{t("form.sectionDetails")}</legend>

        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t("form.sampleLabel")}
            name="sample"
            id={`${formId}-sample`}
            value={values.sample}
            onChange={(next) => patch({ sample: next })}
            maxLength={LIMITS.sample}
            required
            hint={t("form.sampleHint")}
            {...errorProp("sample")}
          />

          {products === undefined ? null : (
            <PopupButton<string>
              label={t("form.productLabel")}
              name="productId"
              id={`${formId}-product`}
              value={values.productId}
              options={productOptions}
              onChange={(next) => patch({ productId: next })}
              hint={t("form.productHint")}
              {...errorProp("productId")}
            />
          )}

          <TextField
            label={t("form.lotLabel")}
            name="lotCode"
            id={`${formId}-lot`}
            value={values.lotCode}
            onChange={(next) => patch({ lotCode: next })}
            maxLength={LIMITS.lotCode}
            mono
            {...errorProp("lotCode")}
          />

          <TextField
            label={t("form.purityLabel")}
            name="purity"
            id={`${formId}-purity`}
            value={values.purity}
            onChange={(next) => patch({ purity: next })}
            inputMode="decimal"
            maxLength={6}
            hint={t("form.purityHint")}
            {...errorProp("purity")}
          />

          <TextField
            label={t("form.laboratoryLabel")}
            name="laboratory"
            id={`${formId}-laboratory`}
            value={values.laboratory}
            onChange={(next) => patch({ laboratory: next })}
            maxLength={LIMITS.laboratory}
            hint={t("form.laboratoryHint")}
            {...errorProp("laboratory")}
          />

          <TextField
            label={t("form.verificationKeyLabel")}
            name="verificationKey"
            id={`${formId}-key`}
            value={values.verificationKey}
            onChange={(next) => patch({ verificationKey: next })}
            maxLength={LIMITS.verificationKey}
            mono
            {...errorProp("verificationKey")}
          />

          <TextField
            label={t("form.verificationUrlLabel")}
            name="verificationUrl"
            id={`${formId}-url`}
            type="url"
            inputMode="url"
            value={values.verificationUrl}
            onChange={(next) => patch({ verificationUrl: next })}
            maxLength={LIMITS.verificationUrl}
            hint={t("form.verificationUrlHint")}
            className="sm:col-span-2"
            {...errorProp("verificationUrl")}
          />
        </div>
      </fieldset>

      <fieldset className="m-0 min-w-0 border-0 p-0" disabled={submitting}>
        <legend className={LEGEND_CLASS}>{t("form.sectionVisibility")}</legend>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Checkbox
              label={t("form.publishedLabel")}
              name="published"
              checked={values.published}
              onChange={(checked) => patch({ published: checked })}
            />
            <p className="m-0 text-[11px] leading-4 text-[var(--label-secondary)]">
              {t("form.publishedHint")}
            </p>
          </div>

          <TextField
            label={t("form.sortOrderLabel")}
            name="sortOrder"
            id={`${formId}-sort`}
            value={values.sortOrder}
            onChange={(next) => patch({ sortOrder: next })}
            inputMode="numeric"
            maxLength={6}
            hint={t("form.sortOrderHint")}
            {...errorProp("sortOrder")}
          />
        </div>
      </fieldset>

      <div id={`${formId}-error`}>
        {formMessage === undefined ? null : (
          <Notice tone="danger" placement="inline">
            {formMessage}
          </Notice>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--separator-weak)] pt-[var(--card-p)]">
        {dangerAction}
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {cancelHref === undefined ? null : (
            <Link href={cancelHref} className={buttonClassName({ variant: "standard" })}>
              {t("form.cancel")}
            </Link>
          )}
          <Button
            type="submit"
            variant="prominent"
            pending={submitting}
            pendingLabel={t("form.submitting")}
          >
            {mode === "create" ? t("form.submitCreate") : t("form.submitSave")}
          </Button>
        </div>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Pure helpers — exported for direct testing.
// ---------------------------------------------------------------------------

const PURITY_PATTERN = /^(\d{1,3})(?:[.,](\d{1,2}))?$/;

/**
 * A measured purity as an operator types it — "99,74" or "99.74" — into a
 * number. String arithmetic only: the digits become integer HUNDREDTHS before
 * the range check, so "100,01" is refused exactly rather than by a float
 * comparison. Blank is a valid "not stated" (`null`).
 */
export function parsePurityPercent(
  raw: string,
): { readonly ok: true; readonly value: number | null } | { readonly ok: false } {
  const text = raw.trim();
  if (text === "") return { ok: true, value: null };

  const match = PURITY_PATTERN.exec(text);
  if (match === null) return { ok: false };

  const whole = Number.parseInt(match[1] ?? "", 10);
  const fraction = Number.parseInt((match[2] ?? "").padEnd(2, "0"), 10);
  const hundredths = whole * 100 + fraction;
  if (!Number.isInteger(hundredths) || hundredths > 10_000) return { ok: false };

  return { ok: true, value: hundredths / 100 };
}

/** The inverse, for seeding the edit form: 99.5 → "99.5". */
export function formatPurityInput(value: number | null): string {
  return value === null ? "" : String(value);
}

function optionalText(
  raw: string,
  field: keyof typeof LIMITS,
  errors: Record<string, CertificateFormError>,
): string | null {
  const text = raw.trim();
  if (text === "") return null;
  if (text.length > LIMITS[field]) errors[field] = "TOO_LONG";
  return text;
}

/**
 * Turn form strings into a validated request body.
 *
 * Every field is checked FIRST against its own box; the schema parse at the end
 * is the same one the action and the API run, so a payload this returns is one
 * they accept. Create and edit send the SAME complete body — on edit a blank
 * optional field is an explicit `null`, which is how the API spells "clear it".
 * `productId` is left out entirely when the picker is not on screen.
 */
export function buildCertificatePayload(
  values: CertificateFormValues,
  mode: "create" | "edit",
  options: { readonly includeProduct: boolean } = { includeProduct: true },
): CertificateBuildResult {
  const errors: Record<string, CertificateFormError> = {};

  const sample = values.sample.trim();
  if (sample === "") {
    errors["sample"] = "REQUIRED";
  } else if (sample.length > LIMITS.sample) {
    errors["sample"] = "TOO_LONG";
  }

  const lotCode = optionalText(values.lotCode, "lotCode", errors);
  const laboratory = optionalText(values.laboratory, "laboratory", errors);
  const verificationKey = optionalText(values.verificationKey, "verificationKey", errors);
  const verificationUrl = optionalText(values.verificationUrl, "verificationUrl", errors);
  if (verificationUrl !== null && errors["verificationUrl"] === undefined && !isHttpsUrl(verificationUrl)) {
    errors["verificationUrl"] = "INVALID_URL";
  }

  const purity = parsePurityPercent(values.purity);
  if (!purity.ok) errors["purity"] = "INVALID_PURITY";

  const sortText = values.sortOrder.trim();
  let sortOrder = 0;
  if (sortText !== "") {
    const parsed = /^\d{1,6}$/.test(sortText) ? Number.parseInt(sortText, 10) : Number.NaN;
    if (!Number.isInteger(parsed) || parsed > MAX_SORT_ORDER) {
      errors["sortOrder"] = "INVALID_SORT_ORDER";
    } else {
      sortOrder = parsed;
    }
  }

  if (Object.keys(errors).length > 0 || !purity.ok) {
    return { ok: false, errors };
  }

  const body = {
    sample,
    ...(options.includeProduct
      ? { productId: values.productId === "" ? null : values.productId }
      : {}),
    lotCode,
    purityPercent: purity.value,
    laboratory,
    verificationKey,
    verificationUrl,
    published: values.published,
    sortOrder,
  };

  if (mode === "create") {
    const parsed = createCertificateSchema.safeParse(body);
    if (!parsed.success) return { ok: false, errors: collectIssues(parsed.error.issues, errors) };
    return { ok: true, mode: "create", value: parsed.data };
  }

  const parsed = updateCertificateSchema.safeParse(body);
  if (!parsed.success) return { ok: false, errors: collectIssues(parsed.error.issues, errors) };
  return { ok: true, mode: "edit", value: parsed.data };
}

function isHttpsUrl(value: string): boolean {
  if (!value.startsWith("https://")) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/** Fold any remaining schema issue onto its field. */
function collectIssues(
  issues: readonly z.ZodIssue[],
  errors: Record<string, CertificateFormError>,
): CertificateFieldErrors {
  for (const issue of issues) {
    const field = issue.path[0];
    const key = typeof field === "string" ? field : "sample";
    errors[key] ??= key === "verificationUrl" ? "INVALID_URL" : "INVALID";
  }
  return errors;
}

/** Seed the form from an existing certificate, or from blank defaults. */
export function toCertificateFormValues(
  certificate: AdminCertificate | undefined,
): CertificateFormValues {
  if (certificate === undefined) {
    return {
      sample: "",
      productId: "",
      lotCode: "",
      purity: "",
      laboratory: "",
      verificationKey: "",
      verificationUrl: "",
      // Off until someone decides otherwise — nothing shows without a file anyway.
      published: false,
      sortOrder: "0",
    };
  }

  return {
    sample: certificate.sample,
    productId: certificate.productId ?? "",
    lotCode: certificate.lotCode ?? "",
    purity: formatPurityInput(certificate.purityPercent),
    laboratory: certificate.laboratory ?? "",
    verificationKey: certificate.verificationKey ?? "",
    verificationUrl: certificate.verificationUrl ?? "",
    published: certificate.published,
    sortOrder: String(certificate.sortOrder),
  };
}
