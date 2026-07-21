"use client";

import { useState } from "react";

export interface DeleteProductButtonProps {
  readonly productSlug: string;
  readonly onConfirm: () => Promise<void>;
}

/**
 * Soft-delete a product behind a typed confirmation.
 *
 * WHY TYPE-TO-CONFIRM RATHER THAN AN OK/CANCEL DIALOG: a two-button dialog is
 * dismissed by muscle memory, and this action removes a product from the
 * storefront. Requiring the slug means the operator has to read which product
 * they are on — which is the entire safety property, since the most likely
 * mistake is deleting the right-looking row on the wrong page.
 *
 * WHAT IT IS NOT: destructive. The API soft-deletes (`deletedAt` + ARCHIVED) and
 * offers a restore, because orders and invoices reference products forever. The
 * copy says so rather than implying the data is gone, so an operator who
 * genuinely needs a hard delete goes and asks instead of assuming this did it.
 */
export function DeleteProductButton({
  productSlug,
  onConfirm,
}: DeleteProductButtonProps) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirmed = typed.trim() === productSlug;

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
      // Surfaced rather than swallowed: a failed delete that closes the dialog
      // looks exactly like a successful one until the next page load.
      setError(cause instanceof Error ? cause.message : "The product was not deleted.");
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
        Delete product
      </button>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-product-title"
      className="rounded-lg border border-red-300 bg-red-50 p-4"
    >
      <h2 id="delete-product-title" className="text-sm font-semibold text-red-900">
        Delete this product?
      </h2>
      <p className="mt-1 text-sm text-red-900">
        It will be archived and hidden from the storefront. Existing orders and
        invoices keep their record of it, and you can restore it afterwards.
      </p>

      <label htmlFor="delete-confirm" className="mt-3 block text-sm text-red-900">
        Type <span className="font-mono font-semibold">{productSlug}</span> to confirm
      </label>
      <input
        id="delete-confirm"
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
          {busy ? "Deleting…" : "Delete product"}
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
          Cancel
        </button>
      </div>
    </div>
  );
}
