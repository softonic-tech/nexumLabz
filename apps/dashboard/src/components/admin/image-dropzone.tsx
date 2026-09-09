"use client";

import { useId, useState, type DragEvent } from "react";
import { useTranslations } from "next-intl";
import { ACCEPTED_IMAGE_TYPES } from "@/lib/admin/upload-product-image";

/**
 * The file control for product images.
 *
 * A native `<input type="file">` renders as a browser-chrome button whose label
 * an operator cannot read ("No file chosen"), whose hit area is a few dozen
 * pixels, and which says nothing about what it accepts. This wraps it in a
 * target that states the formats and the size cap, and accepts a drop.
 *
 * THE INPUT IS STILL THERE, and that matters. It is `sr-only`, NOT
 * `display: none` — a hidden-by-display input is removed from the tab order, so
 * the control becomes mouse-only. Wrapping it in the `<label>` is what makes the
 * whole area click through to it natively, with no JavaScript and no `ref`.
 * `focus-within` then paints the same ring the input would have had.
 */

export interface ImageDropzoneProps {
  readonly onFiles: (files: FileList | null) => void;
  readonly disabled?: boolean;
  readonly multiple?: boolean;
  /** Bumped by the caller to clear the input so the same file can be re-picked. */
  readonly resetKey?: number;
  /** Replaces the prompt while an upload is in flight. */
  readonly busyLabel?: string | undefined;
}

export function ImageDropzone({
  onFiles,
  disabled = false,
  multiple = false,
  resetKey = 0,
  busyLabel,
}: ImageDropzoneProps) {
  const t = useTranslations("admin.productMedia");
  const describedBy = useId();
  const [dragging, setDragging] = useState(false);

  function handleDrop(event: DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    onFiles(event.dataTransfer.files);
  }

  const busy = busyLabel !== undefined && busyLabel !== "";

  return (
    <label
      onDragOver={(event) => {
        // Without preventDefault the browser navigates to the dropped file,
        // which loses the operator's whole form.
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      aria-describedby={describedBy}
      className={[
        "flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed px-6 py-8 text-center transition",
        "focus-within:ring-2 focus-within:ring-zinc-900 focus-within:ring-offset-2",
        disabled
          ? "cursor-not-allowed border-zinc-200 bg-zinc-50 opacity-60"
          : dragging
            ? "border-zinc-900 bg-zinc-100"
            : "border-zinc-300 bg-zinc-50 hover:border-zinc-400 hover:bg-zinc-100",
      ].join(" ")}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="h-6 w-6 text-zinc-400"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 16V4m0 0L8 8m4-4 4 4" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
      </svg>

      <span className="text-sm font-medium text-zinc-900">
        {busy ? busyLabel : t("dropzoneTitle")}
      </span>
      <span id={describedBy} className="text-xs text-zinc-500">
        {t("dropzoneHint")}
      </span>

      {/* sr-only, never `hidden`: it must stay focusable and it is what the
          surrounding label activates. */}
      <input
        key={resetKey}
        type="file"
        accept={ACCEPTED_IMAGE_TYPES}
        multiple={multiple}
        disabled={disabled}
        onChange={(event) => onFiles(event.target.files)}
        className="sr-only"
      />
    </label>
  );
}
