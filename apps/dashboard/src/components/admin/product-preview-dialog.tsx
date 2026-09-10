"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import type { CurrencyCode, Locale, Minor } from "@nexum/contracts";

import { Button } from "@/components/ui/button";
import { Money } from "@/components/ui/money";
import { Dialog } from "@/components/ui/overlay";

import { RichTextPreview } from "./rich-text-preview";

/**
 * The product as the shop will draw it, from copy that has not been saved.
 *
 * A RE-RENDER, NOT THE PAGE. `apps/storefront` is unreachable from here —
 * `@nx/enforce-module-boundaries` stops a `scope:web` app importing another,
 * and `@/*` is app-local — so this mirrors the storefront's product page rather
 * than embedding it. The alternative was a real preview route, which would mean
 * an API path that serves unpublished products; unpublished products are
 * deliberately unreachable at three layers, and widening that for a convenience
 * is a poor trade.
 *
 * PURE DISPLAY. Everything arrives as props already resolved to the locale on
 * screen — prices as branded `Minor`, images as URLs — so this component holds
 * no form state and cannot disagree with the form about what is in it.
 */

export interface PreviewImage {
  readonly url: string;
  readonly alt: string;
}

export interface PreviewVariant {
  readonly key: string;
  /** Null when the variant has no size and no name — the shop shows no picker. */
  readonly label: string | null;
  /** Null when the price has not been typed yet, or does not parse. */
  readonly priceGross: Minor | null;
  readonly compareAtGross: Minor | null;
  readonly soldOut: boolean;
}

export interface ProductPreviewDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly locale: Locale;
  readonly currency: CurrencyCode;
  readonly name: string;
  readonly shortDescription: string;
  readonly description: string;
  readonly images: readonly PreviewImage[];
  readonly variants: readonly PreviewVariant[];
}

export function ProductPreviewDialog({
  open,
  onClose,
  locale,
  currency,
  name,
  shortDescription,
  description,
  images,
  variants,
}: ProductPreviewDialogProps) {
  const t = useTranslations("admin.productForm");
  const tUi = useTranslations("ui");
  const titleId = useId();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const selected =
    variants.find((variant) => variant.key === selectedKey) ?? variants[0] ?? null;
  const [hero] = images;

  // The shop only draws a picker when there is more than one variant AND the
  // labels can tell them apart — the same condition as the storefront's own
  // `showPicker`, so a product that will show no picker shows none here either.
  const showPicker =
    variants.length > 1 && variants.some((variant) => variant.label !== null);

  return (
    <Dialog open={open} onClose={onClose} width="wide" labelledBy={titleId}>
      <div className="p-[var(--card-p)]">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2
              id={titleId}
              className="text-[15px] leading-5 font-semibold tracking-[-0.23px] text-[var(--label)]"
            >
              {t("preview.title")}
            </h2>
            <p className="mt-0.5 text-[11px] leading-4 text-[var(--label-secondary)]">
              {t("preview.hint")}
            </p>
          </div>
          <Button variant="standard" size="compact" onClick={onClose}>
            {tUi("close")}
          </Button>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            {hero === undefined ? (
              <p className="rounded-[var(--r-control)] border border-dashed border-[var(--separator-weak)] p-6 text-center text-[12px] text-[var(--label-secondary)]">
                {t("preview.noImages")}
              </p>
            ) : (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- a staged
                    file is a blob: URL with no width known ahead of time, and
                    next/image cannot optimise one. */}
                <img
                  src={hero.url}
                  alt={hero.alt}
                  className="w-full rounded-[var(--r-control)] object-cover"
                />
                {images.length > 1 && (
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {images.slice(1).map((image) => (
                      <li key={image.url}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- see above */}
                        <img
                          src={image.url}
                          alt={image.alt}
                          className="h-12 w-12 rounded-[var(--r-control)] object-cover"
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>

          <div>
            <h3 className="text-[20px] leading-6 font-semibold tracking-[-0.4px] text-[var(--label)]">
              {name}
            </h3>
            {shortDescription.trim() !== "" && (
              <p className="mt-1 text-[13px] leading-5 whitespace-pre-line text-[var(--label-secondary)]">
                {shortDescription}
              </p>
            )}

            {selected?.priceGross != null && (
              <p className="mt-3 flex items-baseline gap-2">
                <Money
                  amount={selected.priceGross}
                  currency={currency}
                  locale={locale}
                  emphasis
                />
                {selected.compareAtGross != null && (
                  <span className="text-[12px] text-[var(--label-tertiary)] line-through">
                    <Money
                      amount={selected.compareAtGross}
                      currency={currency}
                      locale={locale}
                    />
                  </span>
                )}
              </p>
            )}

            {showPicker && (
              <fieldset className="mt-4 min-w-0 border-0 p-0">
                <legend className="text-[11px] font-semibold text-[var(--label-secondary)]">
                  {t("preview.variantHeading")}
                </legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {variants.map((variant) => (
                    <button
                      key={variant.key}
                      type="button"
                      aria-pressed={variant.key === selected?.key}
                      onClick={() => setSelectedKey(variant.key)}
                      className={`rounded-[var(--r-control)] border px-3 py-1.5 text-[12px] ${
                        variant.key === selected?.key
                          ? "border-[var(--accent)] text-[var(--label)]"
                          : "border-[var(--separator-weak)] text-[var(--label-secondary)]"
                      }`}
                    >
                      {variant.label ?? "—"}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}

            {selected?.soldOut === true && (
              <p className="mt-3 text-[12px] text-[var(--label-tertiary)]">
                {t("preview.soldOut")}
              </p>
            )}

            <div className="mt-4">
              {/* INERT, and said out loud below it. A button that looks live and
                  does nothing is worse than one that says it is a preview. */}
              <Button variant="prominent" size="compact" disabled>
                {t("preview.addToCart")}
              </Button>
              <p className="mt-1 text-[11px] text-[var(--label-tertiary)]">
                {t("preview.disabledHint")}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-4">
          <RichTextPreview
            html={description}
            label={t("previewLabel")}
            emptyLabel={t("previewEmpty")}
          />
        </div>
      </div>
    </Dialog>
  );
}
