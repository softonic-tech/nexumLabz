"use client";

import { TypeToConfirmButton } from "./type-to-confirm-button";

export interface DeleteProductButtonProps {
  readonly productSlug: string;
  readonly onConfirm: () => Promise<void>;
}

/**
 * Soft-delete a product behind a typed confirmation.
 *
 * The interaction now lives in `TypeToConfirmButton`, which the discount surface
 * shares; this file is the product-specific COPY and nothing else. Keeping it as
 * a named component rather than inlining the generic one at each call site means
 * the wording — in particular the "you can restore it afterwards" sentence — is
 * stated once and cannot drift between the product list and the product editor.
 *
 * WHAT THIS IS NOT: destructive. The API soft-deletes (`deletedAt` + ARCHIVED)
 * and offers a restore, because orders and invoices reference products forever.
 * The copy says so rather than implying the data is gone, so an operator who
 * genuinely needs a hard delete goes and asks instead of assuming this did it.
 *
 * The copy is hardcoded English, matching every other component under the admin
 * route group. That is a pre-existing, repo-wide inconsistency with the
 * translate-everything rule (the new discount surface does NOT propagate it);
 * fixing it here would change strings that `order-controls.test.tsx` asserts on
 * and belongs in the sweep that translates the whole admin area at once.
 */
export function DeleteProductButton({
  productSlug,
  onConfirm,
}: DeleteProductButtonProps) {
  return (
    <TypeToConfirmButton
      phrase={productSlug}
      triggerLabel="Delete product"
      title="Delete this product?"
      body="It will be archived and hidden from the storefront. Existing orders and invoices keep their record of it, and you can restore it afterwards."
      prompt={
        <>
          Type <span className="font-mono font-semibold">{productSlug}</span> to
          confirm
        </>
      }
      confirmLabel="Delete product"
      busyLabel="Deleting…"
      cancelLabel="Cancel"
      fallbackError="The product was not deleted."
      onConfirm={onConfirm}
    />
  );
}
