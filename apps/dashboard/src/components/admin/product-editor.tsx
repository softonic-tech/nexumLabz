"use client";

import { useState, type ReactNode } from "react";
import type { CreateProduct, CurrencyCode, Product } from "@nexum/contracts";
import {
  addProductMediaAction,
  createMediaUploadUrlAction,
  createProductAction,
  deleteProductAction,
  publishProductAction,
  unpublishProductAction,
  updateProductAction,
} from "@/lib/admin/actions";
import { ProductForm } from "./product-form";
import { DeleteProductButton } from "./delete-product-button";
import { StagedImagePicker, type StagedImage } from "./staged-image-picker";
import { uploadProductImage } from "@/lib/admin/upload-product-image";

export interface ProductEditorProps {
  /** Absent when creating. */
  readonly product?: Product;
  readonly currency: CurrencyCode;
  /**
   * The media manager for an EXISTING product, supplied by the page.
   *
   * Passed in rather than built here because it needs server actions bound to a
   * product that already exists; when creating, this component supplies its own
   * staged picker instead.
   */
  readonly mediaSlot?: ReactNode;
}

/**
 * The client boundary around the product form.
 *
 * Exists so the page itself stays a server component: it holds the submit/error
 * state and calls the server actions, while every read (the product, its
 * variants, its sync status) happens server-side. `fetch high, render pure`.
 *
 * Publish and unpublish are SEPARATE actions rather than a status dropdown save,
 * because the API treats them as separate operations with their own rules —
 * publishing requires at least one active variant and at least one translation,
 * and it returns a specific error naming whichever is missing. Folding them into
 * a generic PATCH would replace that message with a validation failure against a
 * field the operator did not touch.
 */
export function ProductEditor({ product, currency, mediaSlot }: ProductEditorProps) {
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  /**
   * Images chosen before the product exists. Only meaningful while CREATING —
   * an existing product uses the media manager on its own page, which uploads
   * immediately because it already has an id.
   */
  const [staged, setStaged] = useState<readonly StagedImage[]>([]);

  async function handleSubmit(value: CreateProduct): Promise<void> {
    setError(undefined);

    const result =
      product === undefined
        ? await createProductAction(value)
        : await updateProductAction(product.id, value);

    if (!result.ok) {
      // Thrown so the form's own catch surfaces it, keeping one error path
      // rather than two competing ones.
      throw new Error(result.message);
    }

    if (product === undefined) {
      const productId = result.data.id;

      // The product exists now, so its images can finally be uploaded — this is
      // the whole reason they were staged rather than sent with the form.
      //
      // SEQUENTIAL, not Promise.all: `sortOrder` is positional and the storefront
      // shows the lowest, so racing them would make the primary image whichever
      // upload happened to finish first.
      for (const [index, image] of staged.entries()) {
        await uploadProductImage(
          { requestUpload: createMediaUploadUrlAction, attach: addProductMediaAction },
          {
            productId,
            file: image.file,
            alt: {
              ...(image.altEs.trim() === "" ? {} : { es: image.altEs.trim() }),
              ...(image.altEn.trim() === "" ? {} : { en: image.altEn.trim() }),
            },
            sortOrder: index,
          },
        );
        // A failed image is NOT thrown: the product is already saved, and
        // undoing that would be worse than landing on its edit page with one
        // picture missing and an uploader right there. The edit page is the
        // recovery surface.
      }

      // A created product has a new id, so the edit page is a different URL.
      window.location.assign(`/admin/products/${productId}`);
    }
  }

  async function runLifecycle(
    action: (id: string) => Promise<{ ok: boolean; message?: string }>,
  ): Promise<void> {
    if (product === undefined) {
      return;
    }

    setBusy(true);
    setError(undefined);
    try {
      const result = await action(product.id);
      if (!result.ok) {
        setError(result.message ?? "The action failed.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {product !== undefined && (
        <div className="mb-6 flex flex-wrap items-center gap-3">
          {product.status === "ACTIVE" ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => runLifecycle(unpublishProductAction)}
              className="rounded border border-zinc-300 px-3 py-1.5 text-sm disabled:opacity-40"
            >
              Unpublish
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => runLifecycle(publishProductAction)}
              className="rounded bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
            >
              Publish
            </button>
          )}

          <DeleteProductButton
            productSlug={product.slug}
            onConfirm={async () => {
              const result = await deleteProductAction(product.id);
              if (!result.ok) {
                throw new Error(result.message);
              }
              window.location.assign("/admin/products");
            }}
          />
        </div>
      )}

      {error !== undefined && (
        <p
          role="alert"
          className="mb-4 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-900"
        >
          {error}
        </p>
      )}

      <ProductForm
        {...(product === undefined ? {} : { product })}
        currency={currency}
        onSubmit={handleSubmit}
        submitLabel={product === undefined ? "Create product" : "Save changes"}
        helperText={
          product === undefined && staged.length > 0
            ? `${staged.length} image${staged.length === 1 ? "" : "s"} will upload after the product is created`
            : ""
        }
        // The images control, rendered at the top of the form's main column.
        // Creating STAGES files until there is an id to presign against; editing
        // hands over the manager that uploads immediately. Same position, two
        // behaviours — which is exactly why the form takes a slot.
        mediaSlot={
          product === undefined ? (
            <StagedImagePicker images={staged} onChange={setStaged} disabled={busy} />
          ) : (
            mediaSlot
          )
        }
      />
    </div>
  );
}
