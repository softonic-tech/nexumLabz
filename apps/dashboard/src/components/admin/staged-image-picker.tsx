"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ImageDropzone } from "./image-dropzone";

/**
 * Images chosen while CREATING a product, held in the browser until it exists.
 *
 * WHY STAGING RATHER THAN UPLOADING. The presign endpoint is scoped to a
 * `productId`, so no object key can be issued before the product row does. The
 * alternatives were worse: allowing product-less uploads means orphaned objects
 * nothing will ever clean up, and making the operator save first and come back
 * is the two-step flow this replaces.
 *
 * So the files sit here, and the editor uploads them the moment it has an id.
 * The failure mode is honest and recoverable: if an upload fails, the product is
 * already saved and the operator lands on its edit page with the uploader on it.
 */

export interface StagedImage {
  readonly file: File;
  readonly previewUrl: string;
  readonly altEs: string;
  readonly altEn: string;
}

export interface StagedImagePickerProps {
  readonly images: readonly StagedImage[];
  readonly onChange: (images: readonly StagedImage[]) => void;
  readonly disabled?: boolean;
}

export function StagedImagePicker({ images, onChange, disabled = false }: StagedImagePickerProps) {
  const t = useTranslations("admin.productMedia");
  const [inputKey, setInputKey] = useState(0);

  // Object URLs are a document-lifetime leak until revoked, and this component
  // unmounts on navigation right after a successful create.
  useEffect(() => {
    return () => {
      for (const image of images) URL.revokeObjectURL(image.previewUrl);
    };
    // Deliberately on unmount only: revoking on every change would kill the
    // preview of an image the operator is still looking at.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function add(files: FileList | null): void {
    if (files === null) return;
    const added = [...files].map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
      altEs: "",
      altEn: "",
    }));
    onChange([...images, ...added]);
    // Reset the input so picking the SAME file again still fires a change.
    setInputKey((key) => key + 1);
  }

  function update(index: number, patch: Partial<StagedImage>): void {
    onChange(images.map((image, i) => (i === index ? { ...image, ...patch } : image)));
  }

  function remove(index: number): void {
    const target = images[index];
    if (target !== undefined) URL.revokeObjectURL(target.previewUrl);
    onChange(images.filter((_, i) => i !== index));
  }

  return (
    <div>
      {/* No heading here: the Panel that hosts this supplies it. The hint stays,
          because it is specific to STAGED files rather than to images in
          general. */}
      <p className="mb-3 text-xs text-zinc-500">{t("stagedHint")}</p>

      {images.length > 0 && (
        <ul className="mb-3 flex flex-wrap gap-3" data-testid="staged-image-list">
          {images.map((image, index) => (
            <li key={image.previewUrl} className="w-48 rounded border border-zinc-200 p-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local
                  object URL for a file the operator just picked; there is nothing
                  for next/image to optimise and no remote host to allow-list. */}
              <img
                src={image.previewUrl}
                alt={image.altEs === "" ? image.file.name : image.altEs}
                className="h-28 w-full rounded object-cover"
              />
              <p className="mt-1 truncate text-xs text-zinc-500">
                {index === 0 ? t("primary") : `#${index + 1}`} · {image.file.name}
              </p>
              <input
                value={image.altEs}
                onChange={(event) => update(index, { altEs: event.target.value })}
                placeholder={t("altEs")}
                maxLength={300}
                disabled={disabled}
                className="mt-1 w-full rounded border border-zinc-300 px-1 py-0.5 text-xs"
              />
              <input
                value={image.altEn}
                onChange={(event) => update(index, { altEn: event.target.value })}
                placeholder={t("altEn")}
                maxLength={300}
                disabled={disabled}
                className="mt-1 w-full rounded border border-zinc-300 px-1 py-0.5 text-xs"
              />
              <button
                type="button"
                onClick={() => remove(index)}
                disabled={disabled}
                className="mt-1 text-xs underline disabled:opacity-50"
              >
                {t("remove")}
              </button>
            </li>
          ))}
        </ul>
      )}

      <ImageDropzone onFiles={add} disabled={disabled} multiple resetKey={inputKey} />
    </div>
  );
}
