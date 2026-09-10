"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  createProductSchema,
  type CreateProduct,
  type CurrencyCode,
  type Locale,
  type Product,
} from "@nexum/contracts";

import { Button } from "@/components/ui/button";
import { MoneyField, PopupButton, TextArea, TextField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Checkbox } from "@/components/ui/toggle";
import {
  formatMinorAsInput,
  parseMajorUnitInput,
  type MoneyInputError,
} from "@/lib/admin/money-input";

/**
 * Create/edit form for a product and its variants — the largest form in the app.
 *
 * THREE RULES GOVERN THIS FILE.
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
 * 3. EVERY `Panel` IS A `<fieldset disabled={submitting}>` WITH A `<legend>`,
 *    and that is a mechanism rather than a paint choice. `disabled` on a
 *    fieldset disables every control inside it, which is how the whole form
 *    freezes during a submit without threading a prop through forty inputs; the
 *    legend is the group name a screen reader announces before each field.
 *    Rewriting a panel as a `<div>` with an `<h2>` looks identical, silently
 *    un-freezes the form, and removes the group name — so the freeze is now
 *    asserted directly in `product-form.test.tsx` rather than left to review.
 *
 * Client-side validation is a COURTESY, never a control. The API re-validates
 * everything with the same schema plus `.strict()`, and recomputes every price
 * server-side. Nothing here is load-bearing for security.
 *
 * WHAT THE REDESIGN CHANGED. The three stacked copy panels became the drawn
 * LOCALE PAIR — Spanish and English side by side, each carrying a live count of
 * its own empty fields, so "the English is behind" is visible without clicking
 * anything. The bare inputs became the kit's `TextField`/`MoneyField`/
 * `PopupButton`, which is what brings the `aria-describedby`/`aria-invalid`
 * wiring this file used to hand-roll. And the save bar gained an unsaved-changes
 * dot. There is NO sync column and no sync anything: the catalog mirror is
 * deleted, and under Whop an unmirrored variant is not a thing that exists.
 */

/** Form-local variant state. Every field is a string: that is what an input holds. */
interface VariantDraft {
  readonly key: string;
  readonly sku: string;
  /**
   * The variant's per-locale name — CARRIED, NOT SHOWN.
   *
   * There is no input for it, and that is deliberate rather than an omission:
   * the value round-trips through `toFormValues` → `buildVariantName` so that
   * saving an untouched form cannot erase a name the form never displayed. The
   * artboard draws a "Nombre" column for it; the message catalogue has no label
   * for one, so the input is a follow-up and the erasure is not.
   */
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

/**
 * The translated copy `buildPayload` needs, passed IN rather than looked up.
 *
 * `buildPayload` is a pure function with its own tests, so it cannot call a
 * hook — and it must not fall back to an English default either, because a
 * default that works is a default nobody replaces. The component assembles this
 * from `admin.common.moneyErrors` (a total `Record` over the parser's closed
 * failure union) and `admin.productForm.fieldErrors`, so a new failure mode is
 * a compile error here rather than a blank message beside a mispriced product.
 */
export interface ProductFormMessages {
  readonly money: Readonly<Record<MoneyInputError, string>>;
  readonly compareAtTooLow: string;
  readonly notAWholeNumber: string;
  readonly notWholeGrams: string;
}

export interface ProductFormProps {
  /** Absent for create. Present for edit, and seeds every field. */
  readonly product?: Product;
  readonly currency: CurrencyCode;
  /**
   * Receives a payload that has ALREADY been parsed by `createProductSchema`,
   * so the callback cannot be handed an unvalidated shape.
   */
  readonly onSubmit: (value: CreateProduct) => Promise<void>;
  readonly submitLabel: string;
  /**
   * The images control, rendered under the variants.
   *
   * A SLOT rather than a built-in, because the two callers need different
   * behaviour: creating stages files until the product has an id, editing
   * uploads immediately against one that already exists. The form owns where
   * images sit; it does not own how they are stored.
   */
  readonly mediaSlot?: ReactNode;
  /** Shown in the save bar — a reminder of what saving will do. */
  readonly helperText?: string;
  /** Rendered above the actions — e.g. an API error from a failed save. */
  readonly formError?: string | undefined;
}

/** Field-path → message. Keyed by the same dotted path zod reports. */
type FieldErrors = Readonly<Record<string, string>>;

/**
 * A language is named in its own language, here and in the drawn artboard.
 *
 * NOT translated, and not a message key: "Español" is "Español" to an English
 * reader picking which column to fill in, exactly as a language switcher never
 * says "Spanish / Inglés". The FIELD labels inside each column stay in the
 * operator's own locale — they describe the form, not the content.
 */
const LANGUAGE_NAME: Readonly<Record<Locale, string>> = {
  es: "Español",
  en: "English",
};

const PRODUCT_STATUSES: readonly ProductFormValues["status"][] = [
  "DRAFT",
  "ACTIVE",
  "ARCHIVED",
];

const TAX_CLASSES: readonly ProductFormValues["taxClass"][] = [
  "STANDARD",
  "REDUCED",
  "ZERO_RATED",
];

export function ProductForm({
  mediaSlot,
  helperText = "",
  product,
  currency,
  onSubmit,
  submitLabel,
  formError,
}: ProductFormProps) {
  const t = useTranslations("admin.productForm");
  const tCommon = useTranslations("admin.common");
  const tStatus = useTranslations("status");
  const tUi = useTranslations("ui");
  const formId = useId();

  /**
   * The values the form OPENED with, kept so the save bar can say whether
   * anything has actually changed. Seeded once by the state initialiser: a prop
   * that arrives again after a server re-render must not silently redefine what
   * "unsaved" means while the operator is typing.
   */
  const [initial] = useState<ProductFormValues>(() => toFormValues(product, currency));
  const [values, setValues] = useState<ProductFormValues>(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  /** Fallback for a rejecting `onSubmit` the parent did not surface itself. */
  const [submitError, setSubmitError] = useState<string | null>(null);

  const messages: ProductFormMessages = {
    // Spelled out rather than derived from a key map, because a total `Record`
    // over `MoneyInputError` is the thing that fails to compile when the parser
    // grows a seventh failure mode.
    money: {
      EMPTY: tCommon("moneyErrors.EMPTY"),
      NOT_A_NUMBER: tCommon("moneyErrors.NOT_A_NUMBER"),
      GROUPING_SEPARATOR: tCommon("moneyErrors.GROUPING_SEPARATOR"),
      NEGATIVE: tCommon("moneyErrors.NEGATIVE"),
      TOO_MANY_DECIMALS: tCommon("moneyErrors.TOO_MANY_DECIMALS"),
      TOO_LARGE: tCommon("moneyErrors.TOO_LARGE"),
    },
    compareAtTooLow: t("fieldErrors.COMPARE_AT_TOO_LOW"),
    notAWholeNumber: t("fieldErrors.NOT_A_WHOLE_NUMBER"),
    notWholeGrams: t("fieldErrors.NOT_WHOLE_GRAMS"),
  };

  const dirty = !sameValues(values, initial);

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

    const built = buildPayload(values, messages);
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
      setSubmitError(cause instanceof Error ? cause.message : t("saveFailed"));
    } finally {
      // Reset even on failure: leaving the button disabled would strand the
      // operator with no way to retry.
      setSubmitting(false);
    }
  }

  const shownError = formError ?? submitError ?? undefined;

  return (
    <form onSubmit={handleSubmit} noValidate aria-describedby={`${formId}-error`}>
      <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
        {/* MAIN COLUMN, in the order the work happens and the order Part 5 draws:
            the copy, then what each size costs, then the pictures. Images are no
            longer first — the uploader now carries its own heading, empty state
            and alt-text editor, so it no longer has to lead to be found. */}
        <div className="grid min-w-0 gap-4 lg:col-span-2">
          {/* THE LOCALE PAIR. Two panels side by side rather than stacked, so a
              half-translated product is visible at a glance instead of after a
              scroll — which is the whole reason the empty-field count exists. */}
          <div className="grid gap-4 md:grid-cols-2">
            {values.translations.map((translation) => {
              const empty = emptyFieldCount(translation);
              // The count is the panel's DESCRIPTION rather than a badge in its
              // legend: a legend's text is the group's accessible name, and
              // folding a changing count into it would rename the group on every
              // keystroke. A complete non-default locale says nothing at all.
              const annotation =
                empty > 0
                  ? t("emptyFields", { count: empty })
                  : translation.locale === "es"
                    ? t("defaultLocale")
                    : undefined;

              return (
                <Panel
                  key={translation.locale}
                  title={t("sectionCopy", { language: LANGUAGE_NAME[translation.locale] })}
                  {...(annotation === undefined ? {} : { description: annotation })}
                  tone={empty > 0 ? "danger" : "secondary"}
                  disabled={submitting}
                >
                  <div className="grid gap-3">
                    <TextField
                      label={t("nameLabel")}
                      name={`name-${translation.locale}`}
                      value={translation.name}
                      onChange={(value) => updateTranslation(translation.locale, { name: value })}
                      {...optionalError(errors[`translations.${translation.locale}.name`])}
                    />
                    <TextField
                      label={t("summaryLabel")}
                      name={`summary-${translation.locale}`}
                      value={translation.shortDescription}
                      onChange={(value) =>
                        updateTranslation(translation.locale, { shortDescription: value })
                      }
                      {...optionalError(
                        errors[`translations.${translation.locale}.shortDescription`],
                      )}
                    />
                    <TextArea
                      label={t("descriptionLabel")}
                      name={`description-${translation.locale}`}
                      rows={4}
                      value={translation.description}
                      onChange={(value) =>
                        updateTranslation(translation.locale, { description: value })
                      }
                      {...optionalError(errors[`translations.${translation.locale}.description`])}
                    />
                  </div>
                </Panel>
              );
            })}
          </div>

          <Panel
            title={t("variantsTitle")}
            description={t("variantsHint")}
            disabled={submitting}
          >
            {/* NOT a `<table>`, though the artboard draws one. A variant carries
                nine editable fields and the drawing has room for six columns —
                so a table would either drop compare-at, weight and backorder
                (fields the create endpoint accepts and an operator needs) or
                wrap every cell onto two lines, which is a table in name only.
                Rows of labelled fields say the same thing and survive 400px. */}
            <div className="grid gap-4">
              {values.variants.map((variant, index) => (
                <div
                  key={variant.key}
                  // KEPT. Every variant assertion in the suite counts these, and
                  // there is no accessible name that distinguishes "the second
                  // variant" from "the second SKU field".
                  data-testid="variant-row"
                  className="grid gap-3 border-t border-[var(--separator-weak)] pt-4 first:border-t-0 first:pt-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="m-0 text-[13px] font-semibold text-[var(--label)]">
                      {t("variantHeading", { index: index + 1 })}
                    </h3>
                    {values.variants.length > 1 && (
                      <Button
                        variant="destructivePlain"
                        size="compact"
                        onClick={() => removeVariant(variant.key)}
                      >
                        {t("removeVariant")}
                      </Button>
                    )}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField
                      label={t("skuLabel")}
                      name={`sku-${variant.key}`}
                      value={variant.sku}
                      onChange={(value) => updateVariant(variant.key, { sku: value })}
                      // A SKU is compared character by character against a label
                      // on a tub, which is what the mono face is for.
                      mono
                      {...optionalError(errors[`variants.${index}.sku`])}
                    />
                    <MoneyField
                      label={t("priceLabel", { currency })}
                      name={`price-${variant.key}`}
                      value={variant.priceGross}
                      currency={currency}
                      hint={t("priceHint")}
                      // `MoneyField` is `inputMode="decimal"`, never
                      // `type="number"`: a number input's spinner and locale
                      // coercion fight the string parsing this form depends on,
                      // and Safari silently drops a trailing separator
                      // mid-typing.
                      onChange={(next) => updateVariant(variant.key, { priceGross: next.raw })}
                      errorMessages={messages.money}
                      {...optionalError(errors[`variants.${index}.priceGross`])}
                    />
                    <MoneyField
                      label={t("compareAtLabel")}
                      name={`compare-${variant.key}`}
                      value={variant.compareAtGross}
                      currency={currency}
                      hint={t("compareAtHint")}
                      onChange={(next) => updateVariant(variant.key, { compareAtGross: next.raw })}
                      errorMessages={messages.money}
                      {...optionalError(errors[`variants.${index}.compareAtGross`])}
                    />
                    <TextField
                      label={t("weightLabel")}
                      name={`weight-${variant.key}`}
                      value={variant.weightGrams}
                      inputMode="numeric"
                      onChange={(value) => updateVariant(variant.key, { weightGrams: value })}
                      {...optionalError(errors[`variants.${index}.weightGrams`])}
                    />
                    <TextField
                      label={t("initialStockLabel")}
                      name={`stock-${variant.key}`}
                      value={variant.initialStock}
                      inputMode="numeric"
                      onChange={(value) => updateVariant(variant.key, { initialStock: value })}
                      {...optionalError(errors[`variants.${index}.initialStock`])}
                    />
                    <TextField
                      label={t("thresholdLabel")}
                      name={`threshold-${variant.key}`}
                      value={variant.lowStockThreshold}
                      inputMode="numeric"
                      onChange={(value) =>
                        updateVariant(variant.key, { lowStockThreshold: value })
                      }
                      {...optionalError(errors[`variants.${index}.lowStockThreshold`])}
                    />
                  </div>

                  <Checkbox
                    label={t("allowBackorder")}
                    checked={variant.allowBackorder}
                    onChange={(checked) =>
                      updateVariant(variant.key, { allowBackorder: checked })
                    }
                    name={`backorder-${variant.key}`}
                  />
                </div>
              ))}

              <Button variant="standard" size="compact" icon="plus" onClick={addVariant}>
                {t("addVariant")}
              </Button>
            </div>
          </Panel>

          {mediaSlot !== undefined && (
            <Panel title={t("imagesTitle")} description={t("imagesHint")} disabled={submitting}>
              {mediaSlot}
            </Panel>
          )}
        </div>

        {/* SIDEBAR. Slug, status and tax class are set once and rarely revisited;
            keeping them out of the main flow stops them competing with the copy
            and pricing an operator is actually here to write. */}
        <aside className="grid min-w-0 gap-4">
          <Panel title={t("productTitle")} disabled={submitting}>
            <div className="grid gap-3">
              <TextField
                label={t("slugLabel")}
                name="slug"
                value={values.slug}
                hint={t("slugHint")}
                mono
                onChange={(value) => setValues((current) => ({ ...current, slug: value }))}
                {...optionalError(errors["slug"])}
              />

              {/* `PopupButton` hands back the option's own literal type — it
                  looks the selected value up among the options it rendered
                  rather than casting the DOM's `string` — so no narrowing
                  helper is needed and a renamed option is a compile error. */}
              <PopupButton
                label={t("statusLabel")}
                name="status"
                value={values.status}
                options={PRODUCT_STATUSES.map((status) => ({
                  value: status,
                  label: tStatus(`product.${status}`),
                }))}
                onChange={(status) => setValues((current) => ({ ...current, status }))}
                {...optionalError(errors["status"])}
              />

              <PopupButton
                label={t("taxClassLabel")}
                name="taxClass"
                value={values.taxClass}
                hint={t("taxClassHint")}
                options={TAX_CLASSES.map((taxClass) => ({
                  value: taxClass,
                  label: t(`taxClasses.${taxClass}`),
                }))}
                onChange={(taxClass) => setValues((current) => ({ ...current, taxClass }))}
                {...optionalError(errors["taxClass"])}
              />
            </div>
          </Panel>
        </aside>
      </div>

      {/* The id is referenced by the form's `aria-describedby`, so it sits on a
          wrapper: `Notice` owns its own `role="alert"` and takes no id. */}
      <div id={`${formId}-error`} className="mt-4 empty:hidden">
        {shownError === undefined ? null : (
          <Notice tone="danger" placement="inline">
            {shownError}
          </Notice>
        )}
      </div>

      {/* STICKY, AND GLASS. This form is long enough to scroll well past the save
          button, and an operator who cannot see it assumes their work is unsaved.
          The negative gutter margins let the bar span the page's full width while
          the form keeps its own measure.

          ONE BUTTON, not the three the artboard draws. "Guardar y publicar" would
          fold two operations the API keeps apart — publishing has its own rules
          and its own error naming the missing variant or translation, and it
          lives on `ProductEditor` beside Unpublish. "Descartar" is the browser's
          back button plus an unsaved-changes prompt, which is a guard this form
          does not yet install; shipping the button without the guard would make
          it a one-click way to lose the work the dot beside it is warning about. */}
      <div className="sticky bottom-0 z-10 -mx-[var(--gutter)] mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--separator-weak)] bg-[var(--glass-fill-strong)] px-[var(--gutter)] py-2.5 backdrop-blur-[24px]">
        {dirty && (
          <span className="flex items-center gap-1.5 text-[12px] text-[var(--label-secondary)]">
            {/* The dot is decorative; the sentence beside it is what carries the
                state, so nothing is said in colour alone. */}
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full bg-[var(--warning)]"
            />
            {t("unsavedChanges")}
          </span>
        )}
        {helperText === "" ? null : (
          <span className="text-[12px] text-[var(--label-secondary)]">{helperText}</span>
        )}
        <Button
          type="submit"
          variant="prominent"
          size="compact"
          className="ms-auto"
          pending={submitting}
          // The kit's shared "Guardando…", not a product-form copy of it: the
          // in-flight label is the same sentence on every form in the product.
          pendingLabel={tUi("saving")}
          disabled={submitting}
        >
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

/**
 * Spread onto a control only when there IS an error.
 *
 * `exactOptionalPropertyTypes` makes `error={undefined}` a type error rather
 * than a no-op, and the alternative — `error={x ?? ""}` — renders an empty
 * error region and sets `aria-invalid` on a field nobody has touched.
 */
function optionalError(message: string | undefined): { readonly error?: string } {
  return message === undefined ? {} : { error: message };
}

/** How much of one locale's copy is still blank. Drives the drawn red count. */
function emptyFieldCount(translation: TranslationDraft): number {
  return [translation.name, translation.shortDescription, translation.description].filter(
    (value) => value.trim() === "",
  ).length;
}

/**
 * Whether the form still holds exactly what it opened with.
 *
 * Structural rather than field-by-field: every value in `ProductFormValues` is a
 * string, a boolean or an array of those, both sides are built by the same two
 * code paths (`toFormValues` and `emptyVariant`), so key order is stable and
 * `JSON.stringify` is a sound equality here. It is also the only comparison that
 * does not need updating when a field is added — which is exactly the kind of
 * omission that makes an unsaved-changes indicator lie.
 */
function sameValues(a: ProductFormValues, b: ProductFormValues): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

interface PanelProps {
  readonly title: string;
  readonly description?: string;
  /** `danger` for the empty-field count. Never for a heading. */
  readonly tone?: "secondary" | "danger";
  readonly disabled: boolean;
  readonly children: ReactNode;
}

/**
 * One card in the form — and a `<fieldset>`, never a `<div>`.
 *
 * See rule 3 in the file header for why. `ui/card`'s `Card` draws the same
 * surface and cannot be used here: it renders a `<section>`, which has no
 * `disabled` and no group name, so composing it would trade the freeze for a
 * shared import.
 */
function Panel({ title, description, tone = "secondary", disabled, children }: PanelProps) {
  return (
    <fieldset
      disabled={disabled}
      className="m-0 min-w-0 rounded-[var(--r-card)] border-0 bg-[var(--bg-grouped-secondary)] p-[var(--card-p)] shadow-[var(--e-0)] disabled:opacity-60"
    >
      <legend className="float-none p-0 text-[15px] leading-5 font-semibold tracking-[-0.23px] text-[var(--label)]">
        {title}
      </legend>
      {description !== undefined && (
        <p
          className={`mt-1 mb-3 text-[11px] leading-4 ${
            tone === "danger"
              ? "font-semibold text-[var(--danger-text)]"
              : "text-[var(--label-secondary)]"
          }`}
        >
          {description}
        </p>
      )}
      {description === undefined ? <div className="mt-3">{children}</div> : children}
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
 *
 * THE ONE PLACE ENGLISH STILL REACHES AN OPERATOR is a zod issue's own
 * `issue.message` ("String must contain at most 200 character(s)"), and it is
 * the deliberate remaining debt: those messages belong to the contract, the
 * catalogue authors no keys for them, and inventing a per-issue message table
 * here would be a third copy of rules that already live in the schema. Every
 * message this file DECIDES on is translated and arrives through `messages`.
 */
export function buildPayload(
  values: ProductFormValues,
  messages: ProductFormMessages,
): BuildResult {
  const errors: Record<string, string> = {};

  const variants = values.variants.map((variant, index) => {
    const price = parseMajorUnitInput(variant.priceGross, values.currency);
    if (!price.ok) {
      errors[`variants.${index}.priceGross`] = messages.money[price.error];
    }

    // An empty compare-at is legitimately "no sale price", not an error.
    const compareAtRaw = variant.compareAtGross.trim();
    let compareAt: number | null = null;
    if (compareAtRaw.length > 0) {
      const parsed = parseMajorUnitInput(compareAtRaw, values.currency);
      if (parsed.ok) {
        compareAt = parsed.value;
      } else {
        errors[`variants.${index}.compareAtGross`] = messages.money[parsed.error];
      }
    }

    if (price.ok && compareAt !== null && compareAt < price.value) {
      // A compare-at below the selling price renders as a negative discount and
      // is an unlawful price display in several EU jurisdictions. The API
      // rejects it too; catching it here names the field.
      errors[`variants.${index}.compareAtGross`] = messages.compareAtTooLow;
    }

    const weight = parseOptionalInteger(variant.weightGrams);
    if (weight === "invalid") {
      errors[`variants.${index}.weightGrams`] = messages.notWholeGrams;
    }

    const stock = parseOptionalInteger(variant.initialStock);
    if (stock === "invalid") {
      errors[`variants.${index}.initialStock`] = messages.notAWholeNumber;
    }

    const threshold = parseOptionalInteger(variant.lowStockThreshold);
    if (threshold === "invalid") {
      errors[`variants.${index}.lowStockThreshold`] = messages.notAWholeNumber;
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
