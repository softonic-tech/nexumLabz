"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/lib/admin/actions";
import { uploadProductImage } from "@/lib/admin/upload-product-image";
import { ImageDropzone } from "./image-dropzone";

/**
 * Product images: upload, list, remove.
 *
 * THE FILE NEVER PASSES THROUGH THIS APP OR THE API. The server action returns a
 * short-lived signed URL and the browser PUTs the bytes straight to storage —
 * which is why presigning exists. Relaying a megabyte photo through two Node
 * processes would mean two copies in memory, a request-body limit to raise on
 * both, and a timeout to tune; the signed URL grants exactly one PUT to exactly
 * one object key and expires in ten minutes.
 *
 * DIMENSIONS ARE MEASURED HERE because the API requires them and only the client
 * has the decoded image. They are used for layout (`next/image` needs intrinsic
 * size to reserve space), so a wrong value is a visible reflow rather than a
 * silent one.
 */

export interface ProductMediaItem {
  readonly id: string;
  readonly url: string;
  readonly alt: Record<string, string>;
  readonly width: number;
  readonly height: number;
  readonly sortOrder: number;
}

export interface ProductMediaManagerProps {
  readonly productId: string;
  readonly media: readonly ProductMediaItem[];
  readonly onRequestUpload: (input: {
    productId: string;
    contentType: string;
    sizeBytes: number;
  }) => Promise<ActionResult<{ uploadUrl: string; objectKey: string; publicUrl: string }>>;
  readonly onAttach: (
    productId: string,
    input: {
      objectKey: string;
      url: string;
      alt: Record<string, string>;
      width: number;
      height: number;
      sortOrder: number;
    },
  ) => Promise<ActionResult<{ id: string }>>;
  readonly onRemove: (productId: string, mediaId: string) => Promise<ActionResult<{ id: string }>>;
}

export function ProductMediaManager({
  productId,
  media,
  onRequestUpload,
  onAttach,
  onRemove,
}: ProductMediaManagerProps) {
  const t = useTranslations("admin.productMedia");
  const router = useRouter();
  const [resetKey, setResetKey] = useState(0);

  const [altEs, setAltEs] = useState("");
  const [altEn, setAltEn] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  async function handleUpload(file: File): Promise<void> {
    setBusy(true);
    setErrorKey(null);
    try {
      const outcome = await uploadProductImage(
        { requestUpload: onRequestUpload, attach: onAttach },
        {
          productId,
          file,
          // Empty strings are dropped rather than stored: an empty alt is worse
          // than none, because a screen reader announces the filename instead of
          // falling back to the product name.
          alt: {
            ...(altEs.trim() === "" ? {} : { es: altEs.trim() }),
            ...(altEn.trim() === "" ? {} : { en: altEn.trim() }),
          },
          // Appended. The storefront shows the LOWEST sortOrder, so a new upload
          // must not silently become the product's main image.
          sortOrder: media.length,
        },
      );

      if (!outcome.ok) {
        setErrorKey(outcome.reason);
        return;
      }

      setAltEs("");
      setAltEn("");
      setResetKey((key) => key + 1);
      router.refresh();
    } catch {
      setErrorKey("generic");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(mediaId: string): Promise<void> {
    setBusy(true);
    setErrorKey(null);
    try {
      const result = await onRemove(productId, mediaId);
      if (!result.ok) {
        setErrorKey("removeFailed");
        return;
      }
      router.refresh();
    } catch {
      setErrorKey("generic");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {/* No heading here: the Panel that hosts this supplies it. */}

      {errorKey !== null && (
        <p role="alert" className="mb-3 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-900">
          {t(`errors.${errorKey}`)}
        </p>
      )}

      {media.length === 0 ? (
        <p className="mb-4 text-sm text-zinc-500">{t("empty")}</p>
      ) : (
        <ul className="mb-4 flex flex-wrap gap-3" data-testid="product-media-list">
          {[...media]
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((item, index) => (
              <li key={item.id} className="w-40 rounded border border-zinc-200 p-2">
                {/* A plain <img>, deliberately. These are admin thumbnails of an
                    operator's own upload: nobody indexes them, LCP on an admin
                    edit page is not a metric anyone tracks, and `next/image`
                    would require every storage host to be listed in this app's
                    `remotePatterns` — duplicating the storefront's media config
                    so an operator can see the file they just picked. The
                    storefront, where the image IS customer-facing and IS
                    measured, uses next/image. */}
                {/* eslint-disable-next-line @next/next/no-img-element -- see above */}
                <img
                  src={item.url}
                  alt={item.alt["es"] ?? item.alt["en"] ?? ""}
                  width={item.width}
                  height={item.height}
                  className="h-28 w-full rounded object-cover"
                />
                <p className="mt-1 truncate text-xs text-zinc-500">
                  {index === 0 ? t("primary") : `#${index + 1}`} · {item.width}×{item.height}
                </p>
                <button
                  type="button"
                  onClick={() => void handleRemove(item.id)}
                  disabled={busy}
                  className="mt-1 text-xs underline disabled:opacity-50"
                >
                  {t("remove")}
                </button>
              </li>
            ))}
        </ul>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          {t("altEs")}
          <input
            value={altEs}
            onChange={(event) => setAltEs(event.target.value)}
            maxLength={300}
            className="rounded border border-zinc-300 px-2 py-1.5 text-sm"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t("altEn")}
          <input
            value={altEn}
            onChange={(event) => setAltEn(event.target.value)}
            maxLength={300}
            className="rounded border border-zinc-300 px-2 py-1.5 text-sm"
          />
        </label>
        <div className="min-w-[18rem] flex-1">
          <ImageDropzone
            onFiles={(files) => {
              const file = files?.[0];
              if (file !== undefined) void handleUpload(file);
            }}
            disabled={busy}
            resetKey={resetKey}
            busyLabel={busy ? t("uploading") : undefined}
          />
        </div>
      </div>
    </div>
  );
}
