"use client";

import type { HTMLInputTypeAttribute } from "react";

/**
 * A labelled text input.
 *
 * The accessibility wiring is the reason this is a component rather than raw
 * markup repeated per form: `htmlFor`/`id`, `aria-describedby` pointing at both
 * hint and error, and `aria-invalid` are easy to get right once and easy to
 * forget in the fifth form. Getting them wrong means a screen-reader user hears
 * "edit text, blank" and never learns why their submission failed.
 */

export interface TextFieldProps {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly type?: HTMLInputTypeAttribute;
  readonly autoComplete?: string;
  readonly required?: boolean;
  readonly disabled?: boolean;
  readonly hint?: string;
  /** Field-level message. Presence alone drives the invalid styling. */
  readonly error?: string;
  readonly inputMode?: "text" | "email" | "numeric";
  readonly maxLength?: number;
  readonly autoFocus?: boolean;
  /** Extra classes on the input, e.g. the monospaced code variant. */
  readonly inputClassName?: string;
}

export function TextField({
  id,
  name,
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
  required = false,
  disabled = false,
  hint,
  error,
  inputMode,
  maxLength,
  autoFocus = false,
  inputClassName,
}: TextFieldProps) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  // Only ids that actually exist in the DOM may be referenced: a dangling
  // aria-describedby is silently ignored by some screen readers and read as an
  // empty string by others.
  const describedBy = [hint === undefined ? null : hintId, error === undefined ? null : errorId]
    .filter((entry): entry is string => entry !== null)
    .join(" ");

  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <input
        className={inputClassName === undefined ? "input" : `input ${inputClassName}`}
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
        {...(inputMode === undefined ? {} : { inputMode })}
        {...(maxLength === undefined ? {} : { maxLength })}
        // Focusing the first field of a single-purpose auth form is what the
        // user came to do. Used ONLY on the first field of an auth screen —
        // autofocus partway down a content page steals focus from a screen
        // reader mid-sentence.
        autoFocus={autoFocus}
      />
      {hint === undefined ? null : (
        <span className="field__hint" id={hintId}>
          {hint}
        </span>
      )}
      {error === undefined ? null : (
        <span className="field__error" id={errorId}>
          {error}
        </span>
      )}
    </div>
  );
}
