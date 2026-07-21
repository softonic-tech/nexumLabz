"use client";

import { useId, type ReactNode } from "react";
import type { FieldError } from "@nexum/contracts";

/**
 * Labelled form controls with accessible error wiring.
 *
 * Built on the shell's semantic classes (`.field`, `.input`, `.btn`) rather
 * than Tailwind palette utilities. Those classes are bound to the brand tokens
 * copied from the storefront, so a form here renders in the same blue as the
 * shop; hardcoding `indigo-600` would be a near-miss of the brand accent —
 * the kind of divergence nobody files a bug for and everybody notices.
 *
 * The accessibility wiring is why this exists rather than each form hand-rolling
 * an `<input>`. Three things must be true together for an error to reach a
 * screen reader, and each is easy to forget on its own:
 *
 *   - the label's `htmlFor` matches the input's `id`;
 *   - `aria-invalid` marks the control as failing;
 *   - `aria-describedby` points at the message, so it is ANNOUNCED rather than
 *     merely shown in red beside a field the user cannot see.
 */

export interface TextFieldProps {
  readonly label: string;
  readonly name: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly type?: "text" | "email" | "tel" | "password";
  readonly autoComplete?: string;
  readonly required?: boolean;
  readonly disabled?: boolean;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
  readonly maxLength?: number;
}

export function TextField({
  label,
  name,
  value,
  onChange,
  type = "text",
  autoComplete,
  required = false,
  disabled = false,
  error,
  hint,
  maxLength,
}: TextFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;

  const describedBy = [
    error === undefined ? null : errorId,
    hint === undefined ? null : hintId,
  ]
    .filter((part): part is string => part !== null)
    .join(" ");

  return (
    <div className="field">
      <label htmlFor={id} className="field__label">
        {label}
        {required ? (
          <span aria-hidden="true" className="text-warn">
            {" *"}
          </span>
        ) : null}
      </label>

      <input
        id={id}
        name={name}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        disabled={disabled}
        aria-invalid={error !== undefined}
        {...(describedBy === "" ? {} : { "aria-describedby": describedBy })}
        {...(autoComplete === undefined ? {} : { autoComplete })}
        {...(maxLength === undefined ? {} : { maxLength })}
        className="input"
      />

      {hint === undefined ? null : (
        <p id={hintId} className="field__hint">
          {hint}
        </p>
      )}

      {error === undefined ? null : (
        <p id={errorId} className="field__error">
          {error}
        </p>
      )}
    </div>
  );
}

export interface SelectFieldProps<T extends string> {
  readonly label: string;
  readonly name: string;
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly disabled?: boolean;
}

/**
 * Generic over the option union, so `onChange` hands back the exact literal
 * type rather than `string`. That is what lets a caller pass the value straight
 * into a `.strict()` request schema without re-narrowing it.
 */
export function SelectField<T extends string>({
  label,
  name,
  value,
  onChange,
  options,
  disabled = false,
}: SelectFieldProps<T>) {
  const id = useId();

  return (
    <div className="field">
      <label htmlFor={id} className="field__label">
        {label}
      </label>
      <select
        id={id}
        name={name}
        value={value}
        disabled={disabled}
        onChange={(event) => {
          // The DOM hands back `string`. Rather than cast it to `T`, look the
          // value up among the options we rendered — the only values this
          // control can actually produce.
          const selected = options.find((option) => option.value === event.target.value);
          if (selected !== undefined) {
            onChange(selected.value);
          }
        }}
        className="input"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export interface CheckboxFieldProps {
  readonly label: string;
  readonly name: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly disabled?: boolean;
}

export function CheckboxField({
  label,
  name,
  checked,
  onChange,
  disabled = false,
}: CheckboxFieldProps) {
  const id = useId();

  return (
    <div className="check">
      <input
        id={id}
        name={name}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <label htmlFor={id}>{label}</label>
    </div>
  );
}

export interface SubmitButtonProps {
  readonly label: string;
  readonly pendingLabel: string;
  readonly isPending: boolean;
}

export function SubmitButton({ label, pendingLabel, isPending }: SubmitButtonProps) {
  return (
    <button type="submit" disabled={isPending} className="btn btn--primary">
      {isPending ? pendingLabel : label}
    </button>
  );
}

export interface FormActionsProps {
  readonly children: ReactNode;
}

export function FormActions({ children }: FormActionsProps) {
  return <div className="flex flex-wrap items-center gap-3 pt-1">{children}</div>;
}

/**
 * Index the API's field errors by path.
 *
 * The API returns `[{ path, message }]`; a form needs `errors[name]`. Doing the
 * lookup with `.find()` at each of a dozen call sites is O(n) per field and,
 * more importantly, easy to get subtly wrong.
 */
export function indexFieldErrors(
  fields: readonly FieldError[] | null,
): Readonly<Record<string, string>> {
  const indexed: Record<string, string> = {};
  for (const field of fields ?? []) {
    // First error per path wins — later duplicates are usually the same
    // constraint reported again by a nested schema.
    if (!(field.path in indexed)) {
      indexed[field.path] = field.message;
    }
  }
  return indexed;
}
