"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import {
  createProductSchema,
  type CreateProduct,
  type CurrencyCode,
  type Locale,
  type Product,
} from "@nexum/contracts";
import {
  MONEY_INPUT_MESSAGES,
  formatMinorAsInput,
  parseMajorUnitInput,
} from "@/lib/admin/money-input";
import { Field } from "./primitives";

/**
 * Create/edit form for a product and its variants.
 *
 * TWO RULES GOVERN THIS FILE.
 *
 * 1. It validates against `createProductSchema` from @nexum/contracts — the SAME
 *    schema the API parses the request with. Not a hand-written mirror of it.
 *    A client-side copy of a server rule drifts the first time either side is
 *    edited, and the failure mode is a form that cheerfully accepts input the
 *    API then rejects with a 400 the operator cannot act on.
 *
 * 2. Prices are entered in MAJOR units and stored in MINOR units, converted only
 *    through `parseMajorUnitInput`. There is no `* 100` in this file and there
 *    must never be one: see money-input.ts for why the float route silently
 *    loses cents.
 *
 * Client-side validation is a COURTESY, never a control. The API re-validates
 * everything with the same schema plus `.strict()`, and recomputes every price
 * server-side. Nothing here is load-bearing for security.
 */

/** Form-local variant state. Every field is a string: that is what an input holds. */
interface VariantDraft {
  readonly key: string;
  readonly sku: string;
  readonly nameEs: string;
  readonly nameEn: string;
  /** MAJOR units as typed, e.g. "49.99". Converted on submit, never on keystroke. */
  readonly priceGross: string;
  readonly compareAtGross: string;
  readonly weightGrams: string;
  readonly initialStock: string;
  readonly lowStockThreshold: string;
  readonly allowBackorder: boolean;
}

interface TranslationDraft {
  readonly locale: Locale;
  readonly name: string;
  readonly shortDescription: string;
  readonly description: string;
}

export interface ProductFormValues {
  readonly slug: string;
  readonly status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  readonly taxClass: "STANDARD" | "REDUCED" | "ZERO_RATED";
  readonly currency: CurrencyCode;
  readonly translations: readonly TranslationDraft[];
  readonly variants: readonly VariantDraft[];
}

export interface ProductFormProps {
  /** Absent for create. Present for edit, and pins each variant's `version`. */
  readonly product?: Product;
  readonly currency: CurrencyCode;
  /**
   * Receives a payload that has ALREADY been parsed by `createProductSchema`,
   * so the callback cannot be handed an unvalidated shape.
   */
  readonly onSubmit: (value: CreateProduct) => Promise<void>;
  readonly submitLabel: string;
  /**
   * The images control, rendered at the TOP of the main column.
   *
   * A SLOT rather than a built-in, because the two callers need different
   * behaviour: creating stages files until the product has an id, editing
   * uploads immediately against one that already exists. The form owns where
   * images sit; it does not own how they are stored.
   */
  readonly mediaSlot?: ReactNode;
  /** Shown beside the save button — a reminder of what saving will do. */
  readonly helperText?: string;
  /** Rendered above the actions — e.g. an API error from a failed save. */
  readonly formError?: string | undefined;
}

/** Field-path → message. Keyed by the same dotted path zod reports. */
type FieldErrors = Readonly<Record<string, string>>;

export function ProductForm({
  mediaSlot,
  helperText = "",
  product,
  currency,
  onSubmit,
  submitLabel,
  formError,
}: ProductFormProps) {
  const formId = useId();
  const [values, setValues] = useState<ProductFormValues>(() =>
    toFormValues(product, currency),
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  /** Fallback for a rejecting `onSubmit` the parent did not surface itself. */
  const [submitError, setSubmitError] = useState<string | null>(null);

  function updateVariant(key: string, patch: Partial<VariantDraft>): void {
    setValues((current) => ({
      ...current,
      variants: current.variants.map((variant) =>
        variant.key === key ? { ...variant, ...patch } : variant,
      ),
    }));
  }

  function updateTranslation(locale: Locale, patch: Partial<TranslationDraft>): void {
    setValues((current) => ({
      ...current,
      translations: current.translations.map((translation) =>
        translation.locale === locale ? { ...translation, ...patch } : translation,
      ),
    }));
  }

  function addVariant(): void {
    setValues((current) => ({
      ...current,
      variants: [...current.variants, emptyVariant()],
    }));
  }

  function removeVariant(key: string): void {
    setValues((current) =>
      // A product must keep at least one variant: the variant is the sellable
      // unit, so removing the last one leaves a product nothing can be bought
      // from. The schema's `.min(1)` would reject it anyway; refusing here means
      // the operator is not told about it only after a round trip.
      current.variants.length <= 1
        ? current
        : {
            ...current,
            variants: current.variants.filter((variant) => variant.key !== key),
          },
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    const built = buildPayload(values);
    if (!built.ok) {
      setErrors(built.errors);
      return;
    }

    setErrors({});
    setSubmitError(null);
    setSubmitting(true);
    try {
      await onSubmit(built.value);
    } catch (cause) {
      // CAUGHT, not merely re-thrown into the void. `handleSubmit` is an async
      // DOM event handler, so a rejection escaping here becomes an unhandled
      // promise rejection: no error boundary sees it, the operator is shown
      // nothing, and the form looks like it saved. Surfacing it locally means a
      // parent that already renders `formError` still works, and one that
      // forgets to catch does not silently lose the failure.
      setSubmitError(
        cause instanceof Error ? cause.message : "The product could not be saved.",
      );
    } finally {
      // Reset even on failure: leaving the button disabled would strand the
      // operator with no way to retry.
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate aria-describedby={`${formId}-error`}>
      <div className="grid gap-6 lg:grid-cols-3">
        {/* MAIN COLUMN. Images first: an operator recognises a product by its
            photo long before its slug, and burying the picker under three
            fieldsets made it look optional. Copy and pricing follow in the order
            the work actually happens. */}
        <div className="space-y-6 lg:col-span-2">
          {mediaSlot !== undefined && (
            <Panel
              title="Images"
              description="The first image is the one the storefront shows."
              disabled={submitting}
            >
              {mediaSlot}
            </Panel>
          )}

      {values.translations.map((translation) => (
        <Panel
          key={translation.locale}
          title={`Copy — ${translation.locale === "es" ? "Español" : "English"}`}
          disabled={submitting}
        >

          <Field
            label="Name"
            htmlFor={`${formId}-name-${translation.locale}`}
            error={errors[`translations.${translation.locale}.name`]}
          >
            <input
              id={`${formId}-name-${translation.locale}`}
              value={translation.name}
              onChange={(event) =>
                updateTranslation(translation.locale, { name: event.target.value })
              }
              className="w-full rounded border border-zinc-300 px-2 py-1.5"
            />
          </Field>

          <Field
            label="Short description"
            htmlFor={`${formId}-short-${translation.locale}`}
            error={errors[`translations.${translation.locale}.shortDescription`]}
          >
            <input
              id={`${formId}-short-${translation.locale}`}
              value={translation.shortDescription}
              onChange={(event) =>
                updateTranslation(translation.locale, {
                  shortDescription: event.target.value,
                })
              }
              className="w-full rounded border border-zinc-300 px-2 py-1.5"
            />
          </Field>

          <Field
            label="Description"
            htmlFor={`${formId}-desc-${translation.locale}`}
            error={errors[`translations.${translation.locale}.description`]}
          >
            <textarea
              id={`${formId}-desc-${translation.locale}`}
              value={translation.description}
              rows={4}
              onChange={(event) =>
                updateTranslation(translation.locale, {
                  description: event.target.value,
                })
              }
              className="w-full rounded border border-zinc-300 px-2 py-1.5"
            />
          </Field>
        </Panel>
      ))}

        <Panel title="Variants" description="At least one. A product with two sizes has no single price, so each is priced on its own." disabled={submitting}>

        {values.variants.map((variant, index) => (
          <div
            key={variant.key}
            className="mb-4 rounded-lg border border-zinc-200 p-4"
            data-testid="variant-row"
          >
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-medium">Variant {index + 1}</h3>
              {values.variants.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeVariant(variant.key)}
                  className="text-xs text-red-700 underline"
                >
                  Remove
                </button>
              )}
            </div>

            <Field
              label="SKU"
              htmlFor={`${formId}-sku-${variant.key}`}
              error={errors[`variants.${index}.sku`]}
            >
              <input
                id={`${formId}-sku-${variant.key}`}
                value={variant.sku}
                onChange={(event) =>
                  updateVariant(variant.key, { sku: event.target.value })
                }
                className="w-full rounded border border-zinc-300 px-2 py-1.5"
              />
            </Field>

            <Field
              label={`Price (${currency}, incl. VAT)`}
              htmlFor={`${formId}-price-${variant.key}`}
              hint="What the customer pays. Net and tax are derived by the API."
              error={errors[`variants.${index}.priceGross`]}
            >
              <input
                id={`${formId}-price-${variant.key}`}
                // `inputMode` rather than `type="number"`: a number input's
                // browser-native spinner and locale coercion fight the string
                // parsing this form depends on, and Safari silently drops a
                // trailing separator mid-typing.
                inputMode="decimal"
                value={variant.priceGross}
                onChange={(event) =>
                  updateVariant(variant.key, { priceGross: event.target.value })
                }
                className="w-40 rounded border border-zinc-300 px-2 py-1.5 font-mono"
                aria-invalid={errors[`variants.${index}.priceGross`] !== undefined}
              />
            </Field>

            <Field
              label="Compare-at price (optional)"
              htmlFor={`${formId}-compare-${variant.key}`}
              hint="The pre-discount reference price. Must be at or above the selling price."
              error={errors[`variants.${index}.compareAtGross`]}
            >
              <input
                id={`${formId}-compare-${variant.key}`}
                inputMode="decimal"
                value={variant.compareAtGross}
                onChange={(event) =>
                  updateVariant(variant.key, { compareAtGross: event.target.value })
                }
                className="w-40 rounded border border-zinc-300 px-2 py-1.5 font-mono"
              />
            </Field>

            <Field
              label="Weight (grams)"
              htmlFor={`${formId}-weight-${variant.key}`}
              error={errors[`variants.${index}.weightGrams`]}
            >
              <input
                id={`${formId}-weight-${variant.key}`}
                inputMode="numeric"
                value={variant.weightGrams}
                onChange={(event) =>
                  updateVariant(variant.key, { weightGrams: event.target.value })
                }
                className="w-32 rounded border border-zinc-300 px-2 py-1.5 font-mono"
              />
            </Field>

            <Field
              label="Initial stock"
              htmlFor={`${formId}-stock-${variant.key}`}
              error={errors[`variants.${index}.initialStock`]}
            >
              <input
                id={`${formId}-stock-${variant.key}`}
                inputMode="numeric"
                value={variant.initialStock}
                onChange={(event) =>
                  updateVariant(variant.key, { initialStock: event.target.value })
                }
                className="w-32 rounded border border-zinc-300 px-2 py-1.5 font-mono"
              />
            </Field>

            <Field
              label="Low-stock threshold"
              htmlFor={`${formId}-threshold-${variant.key}`}
              error={errors[`variants.${index}.lowStockThreshold`]}
            >
              <input
                id={`${formId}-threshold-${variant.key}`}
                inputMode="numeric"
                value={variant.lowStockThreshold}
                onChange={(event) =>
                  updateVariant(variant.key, { lowStockThreshold: event.target.value })
                }
                className="w-32 rounded border border-zinc-300 px-2 py-1.5 font-mono"
              />
            </Field>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={variant.allowBackorder}
                onChange={(event) =>
                  updateVariant(variant.key, { allowBackorder: event.target.checked })
                }
              />
              Allow backorder
            </label>
          </div>
        ))}

        <button
          type="button"
          onClick={addVariant}
          className="rounded border border-zinc-300 px-3 py-1.5 text-sm"
        >
          Add variant
        </button>
        </Panel>
        </div>

        {/* SIDEBAR. Slug, status and tax class are set once and rarely revisited;
            keeping them out of the main flow stops them competing with the copy
            and pricing an operator is actually here to write. */}
        <aside className="space-y-6">
        <Panel title="Product" disabled={submitting}>

        <Field
          label="Slug"
          htmlFor={`${formId}-slug`}
          hint="Lowercase kebab-case. Appears in the storefront URL."
          error={errors["slug"]}
        >
          <input
            id={`${formId}-slug`}
            name="slug"
            value={values.slug}
            onChange={(event) =>
              setValues((current) => ({ ...current, slug: event.target.value }))
            }
            className="w-full rounded border border-zinc-300 px-2 py-1.5"
            aria-invalid={errors["slug"] !== undefined}
          />
        </Field>

        <Field label="Status" htmlFor={`${formId}-status`} error={errors["status"]}>
          <select
            id={`${formId}-status`}
            name="status"
            value={values.status}
            onChange={(event) =>
              setValues((current) => ({
                ...current,
                status: asStatus(event.target.value),
              }))
            }
            className="rounded border border-zinc-300 px-2 py-1.5"
          >
            <option value="DRAFT">Draft</option>
            <option value="ACTIVE">Active</option>
            <option value="ARCHIVED">Archived</option>
          </select>
        </Field>

        <Field
          label="Tax class"
          htmlFor={`${formId}-taxClass`}
          hint="Supplements are reduced-rate in some member states and standard in others."
          error={errors["taxClass"]}
        >
          <select
            id={`${formId}-taxClass`}
            name="taxClass"
            value={values.taxClass}
            onChange={(event) =>
              setValues((current) => ({
                ...current,
                taxClass: asTaxClass(event.target.value),
              }))
            }
            className="rounded border border-zinc-300 px-2 py-1.5"
          >
            <option value="STANDARD">Standard</option>
            <option value="REDUCED">Reduced</option>
            <option value="ZERO_RATED">Zero-rated</option>
          </select>
        </Field>
        </Panel>
        </aside>
      </div>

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

      {/* STICKY. This form is long enough to scroll well past the save button,
          and an operator who cannot see it assumes their work is unsaved. */}
      <div className="sticky bottom-0 -mx-1 mt-6 flex items-center justify-end gap-3 border-t border-zinc-200 bg-white/95 px-1 py-3 backdrop-blur">
        <span className="mr-auto text-xs text-zinc-500">{helperText}</span>
        <button
          type="submit"
          disabled={submitting}
          className="rounded bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {submitting ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}

/**
 * One card in the form.
 *
 * A `<fieldset>` rather than a `<div>`: `disabled` on a fieldset disables every
 * control inside it, which is how the whole form freezes during a submit without
 * threading a prop through forty inputs. The legend is the accessible group name
 * screen readers announce before each field.
 */
function Panel({
  title,
  description,
  disabled,
  children,
}: {
  readonly title: string;
  readonly description?: string;
  readonly disabled: boolean;
  readonly children: ReactNode;
}) {
  return (
    <fieldset
      disabled={disabled}
      className="rounded-lg border border-zinc-200 bg-white p-5 disabled:opacity-60"
    >
      <legend className="px-1 text-sm font-semibold text-zinc-900">{title}</legend>
      {description !== undefined && (
        <p className="mb-4 mt-1 text-xs text-zinc-500">{description}</p>
      )}
      {children}
    </fieldset>
  );
}

// ---------------------------------------------------------------------------
// Pure helpers — exported for direct testing.
// ---------------------------------------------------------------------------

export type BuildResult =
  | { readonly ok: true; readonly value: CreateProduct }
  | { readonly ok: false; readonly errors: FieldErrors };

/**
 * Turn form strings into a validated `CreateProduct`.
 *
 * Money is converted FIRST, through `parseMajorUnitInput`, because a price the
 * admin typed as "49,99,5" must produce a message about the price field rather
 * than a NaN that the schema then reports as "expected number, received nan"
 * against a path the operator cannot map back to a box on the screen.
 *
 * Everything else is left to `createProductSchema.safeParse` — the SAME schema
 * the API uses. Re-implementing "slug must be kebab-case" here would be a second
 * copy of a rule that already exists.
 */
export function buildPayload(values: ProductFormValues): BuildResult {
  const errors: Record<string, string> = {};

  const variants = values.variants.map((variant, index) => {
    const price = parseMajorUnitInput(variant.priceGross, values.currency);
    if (!price.ok) {
      errors[`variants.${index}.priceGross`] = MONEY_INPUT_MESSAGES[price.error];
    }

    // An empty compare-at is legitimately "no sale price", not an error.
    const compareAtRaw = variant.compareAtGross.trim();
    let compareAt: number | null = null;
    if (compareAtRaw.length > 0) {
      const parsed = parseMajorUnitInput(compareAtRaw, values.currency);
      if (parsed.ok) {
        compareAt = parsed.value;
      } else {
        errors[`variants.${index}.compareAtGross`] = MONEY_INPUT_MESSAGES[parsed.error];
      }
    }

    if (price.ok && compareAt !== null && compareAt < price.value) {
      // A compare-at below the selling price renders as a negative discount and
      // is an unlawful price display in several EU jurisdictions. The API
      // rejects it too; catching it here names the field.
      errors[`variants.${index}.compareAtGross`] =
        "The compare-at price must be at or above the selling price.";
    }

    const weight = parseOptionalInteger(variant.weightGrams);
    if (weight === "invalid") {
      errors[`variants.${index}.weightGrams`] = "Enter a whole number of grams.";
    }

    const stock = parseOptionalInteger(variant.initialStock);
    if (stock === "invalid") {
      errors[`variants.${index}.initialStock`] = "Enter a whole number.";
    }

    const threshold = parseOptionalInteger(variant.lowStockThreshold);
    if (threshold === "invalid") {
      errors[`variants.${index}.lowStockThreshold`] = "Enter a whole number.";
    }

    return {
      sku: variant.sku.trim(),
      name: buildVariantName(variant),
      options: {},
      priceGross: price.ok ? price.value : 0,
      compareAtGross: compareAt,
      currency: values.currency,
      weightGrams: weight === "invalid" ? null : weight,
      initialStock: stock === "invalid" || stock === null ? 0 : stock,
      lowStockThreshold: threshold === "invalid" || threshold === null ? 5 : threshold,
      allowBackorder: variant.allowBackorder,
    };
  });

  // Money problems short-circuit: reporting schema errors on a price we already
  // know is unparseable would show the operator two messages for one mistake.
  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const parsed = createProductSchema.safeParse({
    slug: values.slug.trim(),
    status: values.status,
    taxClass: values.taxClass,
    translations: values.translations
      .filter((translation) => translation.name.trim().length > 0)
      .map((translation) => ({
        locale: translation.locale,
        name: translation.name.trim(),
        shortDescription: translation.shortDescription.trim(),
        description: translation.description.trim(),
      })),
    variants,
    categoryIds: [],
    restrictedCountries: [],
  });

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const path = mapIssuePath(issue.path, values);
      // First error per field wins: a stack of messages under one input is
      // noise, and zod reports the most specific failure first.
      errors[path] ??= issue.message;
    }
    return { ok: false, errors };
  }

  return { ok: true, value: parsed.data };
}

/**
 * Map a zod issue path onto the form's field ids.
 *
 * `translations.0.name` is meaningless to the operator, who sees a box under a
 * "Español" heading. Rewriting the index to a locale is what lets the message
 * land under the right field.
 */
function mapIssuePath(
  path: readonly (string | number)[],
  values: ProductFormValues,
): string {
  const [head, index, ...rest] = path;

  if (head === "translations" && typeof index === "number") {
    const locale = values.translations[index]?.locale ?? index;
    return ["translations", locale, ...rest].join(".");
  }

  return path.join(".");
}

/** `null` = empty (legitimate), `"invalid"` = not a whole number. */
function parseOptionalInteger(raw: string): number | null | "invalid" {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (!/^\d+$/.test(trimmed)) {
    return "invalid";
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : "invalid";
}

function buildVariantName(
  variant: VariantDraft,
): Partial<Record<Locale, string>> | null {
  const name: Partial<Record<Locale, string>> = {};
  if (variant.nameEs.trim().length > 0) {
    name.es = variant.nameEs.trim();
  }
  if (variant.nameEn.trim().length > 0) {
    name.en = variant.nameEn.trim();
  }
  // Null rather than {} for a single-variant product: the contract models "this
  // product has no variant-level name" as null, and an empty object would render
  // as a blank label rather than falling back to the product name.
  return Object.keys(name).length === 0 ? null : name;
}

/** Seed the form from an existing product, or from blank defaults. */
export function toFormValues(
  product: Product | undefined,
  currency: CurrencyCode,
): ProductFormValues {
  if (product === undefined) {
    return {
      slug: "",
      status: "DRAFT",
      taxClass: "STANDARD",
      currency,
      translations: [
        { locale: "es", name: "", shortDescription: "", description: "" },
        { locale: "en", name: "", shortDescription: "", description: "" },
      ],
      variants: [emptyVariant()],
    };
  }

  return {
    slug: product.slug,
    status: product.status,
    taxClass: product.taxClass,
    currency,
    translations: (["es", "en"] as const).map((locale) => {
      const existing = product.translations.find(
        (translation) => translation.locale === locale,
      );
      return {
        locale,
        name: existing?.name ?? "",
        shortDescription: existing?.shortDescription ?? "",
        description: existing?.description ?? "",
      };
    }),
    variants: product.variants.map((variant) => ({
      key: variant.id,
      sku: variant.sku,
      nameEs: variant.name?.es ?? "",
      nameEn: variant.name?.en ?? "",
      // Round-trips exactly: formatMinorAsInput is the inverse of
      // parseMajorUnitInput, pinned by a property test in money-input.test.ts.
      // Saving an untouched form must not change the price by a cent.
      priceGross: formatMinorAsInput(variant.price.gross, variant.price.currency),
      compareAtGross:
        variant.price.compareAtGross === null
          ? ""
          : formatMinorAsInput(variant.price.compareAtGross, variant.price.currency),
      weightGrams: variant.weightGrams === null ? "" : String(variant.weightGrams),
      initialStock: String(variant.inventory.onHand),
      lowStockThreshold: String(variant.inventory.lowStockThreshold),
      allowBackorder: variant.inventory.allowBackorder,
    })),
  };
}

let variantCounter = 0;

function emptyVariant(): VariantDraft {
  variantCounter += 1;
  return {
    key: `new-${variantCounter}`,
    sku: "",
    nameEs: "",
    nameEn: "",
    priceGross: "",
    compareAtGross: "",
    weightGrams: "",
    initialStock: "0",
    lowStockThreshold: "5",
    allowBackorder: false,
  };
}

function asStatus(value: string): "DRAFT" | "ACTIVE" | "ARCHIVED" {
  // Narrowed rather than cast. A <select> can only emit its own option values,
  // but the DOM types say `string`, and a cast here would let a renamed option
  // reach the schema as an invalid enum member with no compile-time warning.
  return value === "ACTIVE" ? "ACTIVE" : value === "ARCHIVED" ? "ARCHIVED" : "DRAFT";
}

function asTaxClass(value: string): "STANDARD" | "REDUCED" | "ZERO_RATED" {
  return value === "REDUCED" ? "REDUCED" : value === "ZERO_RATED" ? "ZERO_RATED" : "STANDARD";
}
