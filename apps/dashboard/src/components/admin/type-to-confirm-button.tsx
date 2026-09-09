"use client";

import { useId, useState, type ReactNode } from "react";

/**
 * A message the CALLER has already translated and is explicitly opting in to
 * being shown to an operator.
 *
 * This exists because the dialog used to render `cause.message` for ANY thrown
 * Error. `ActionResult.message` is documented in lib/admin/actions.ts as
 * "Server-authored English — do NOT render it to an operator", and
 * ProductEditor throws exactly that (`new Error(result.message)`), so the
 * extraction turned a one-component slip into a shared one: every future caller
 * would have had to remember the rule. Now an unmarked Error falls back to the
 * caller's translated `fallbackError`, and rendering raw text requires saying so.
 */
export class ConfirmActionError extends Error {
  constructor(translatedMessage: string) {
    super(translatedMessage);
    this.name = "ConfirmActionError";
  }
}

export interface TypeToConfirmButtonProps {
  /** The exact string the operator must type. Compared after trimming. */
  readonly phrase: string;
  /** Label of the button that opens the dialog. */
  readonly triggerLabel: string;
  /** Dialog heading. Wired to `aria-labelledby`. */
  readonly title: string;
  /** What actually happens, in the operator's language. */
  readonly body: ReactNode;
  /**
   * The typed-confirmation instruction, e.g. "Type bpc-157 to confirm".
   *
   * A ReactNode rather than a string because the phrase inside it is rendered
   * monospaced, and because a translated version needs `t.rich` to place that
   * markup — which the CALLER owns, since only it knows which namespace the copy
   * lives in.
   */
  readonly prompt: ReactNode;
  readonly confirmLabel: string;
  /** Shown on the confirm button while `onConfirm` is in flight. */
  readonly busyLabel: string;
  readonly cancelLabel: string;
  /** Shown whenever `onConfirm` rejects with anything but a `ConfirmActionError`. */
  readonly fallbackError: string;
  readonly onConfirm: () => Promise<void>;
}

/**
 * A destructive action behind a typed confirmation.
 *
 * WHY TYPE-TO-CONFIRM RATHER THAN AN OK/CANCEL DIALOG: a two-button dialog is
 * dismissed by muscle memory. Requiring the record's own identifier means the
 * operator has to read WHICH record they are on — which is the entire safety
 * property, since the most likely mistake is acting on the right-looking row on
 * the wrong page.
 *
 * EXTRACTED FROM `DeleteProductButton`, which is now a thin wrapper over it. The
 * discount surface needs the identical interaction with different copy, and a
 * second hand-rolled copy of a safety control is how the two drift until one of
 * them stops being safe.
 *
 * THE A11Y BUG THAT EXTRACTION HAD TO FIX: the original hardcoded
 * `id="delete-confirm"` and `aria-labelledby="delete-product-title"`. Two of
 * these on one page — which the discount detail page would have, if it grew a
 * second destructive action — produce duplicate DOM ids, so the `<label>`
 * points at whichever input the browser found first and a screen reader
 * announces the wrong dialog's title. Every id here comes from `useId()`, so it
 * is unique per instance by construction rather than by nobody having tried yet.
 */
export function TypeToConfirmButton({
  phrase,
  triggerLabel,
  title,
  body,
  prompt,
  confirmLabel,
  busyLabel,
  cancelLabel,
  fallbackError,
  onConfirm,
}: TypeToConfirmButtonProps) {
  const domId = useId();
  const titleId = `${domId}-title`;
  const inputId = `${domId}-input`;

  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirmed = typed.trim() === phrase;

  async function handleConfirm(): Promise<void> {
    if (!confirmed) {
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      setOpen(false);
      setTyped("");
    } catch (cause) {
      // Surfaced rather than swallowed: a failed action that closes the dialog
      // looks exactly like a successful one until the next page load.
      // ONLY a message the caller marked as translated is rendered. Anything
      // else — including a plain Error carrying the API's English — becomes the
      // caller's own translated fallback.
      setError(cause instanceof ConfirmActionError ? cause.message : fallbackError);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded border border-red-300 px-3 py-1.5 text-sm text-red-700"
      >
        {triggerLabel}
      </button>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="rounded-lg border border-red-300 bg-red-50 p-4"
    >
      <h2 id={titleId} className="text-sm font-semibold text-red-900">
        {title}
      </h2>
      <p className="mt-1 text-sm text-red-900">{body}</p>

      <label htmlFor={inputId} className="mt-3 block text-sm text-red-900">
        {prompt}
      </label>
      <input
        id={inputId}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        autoComplete="off"
        className="mt-1 w-full rounded border border-red-300 px-2 py-1.5 font-mono text-sm"
      />

      {error !== null && (
        <p role="alert" className="mt-2 text-sm font-medium text-red-800">
          {error}
        </p>
      )}

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={handleConfirm}
          disabled={!confirmed || busy}
          className="rounded bg-red-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
        >
          {busy ? busyLabel : confirmLabel}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setTyped("");
            setError(null);
          }}
          disabled={busy}
          className="rounded border border-zinc-300 bg-white px-3 py-1.5 text-sm"
        >
          {cancelLabel}
        </button>
      </div>
    </div>
  );
}
