"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import type { CurrencyCode, Locale, Minor } from "@nexum/contracts";
import { formatMoney } from "@nexum/money";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/overlay";

import { RichTextPreview } from "./rich-text-preview";

/**
 * The product as the shop will draw it, from copy that has not been saved.
 *
 * IT MIRRORS `apps/storefront/.../products/[slug]/page.tsx` MARKUP FOR MARKUP —
 * the two-column grid, the type scale, the option pills, the REF line, the usage
 * note, the description block and the add-on strip — because the question it
 * answers is "what will this look like?", and an approximation answers a
 * different question.
 *
 * THAT IS POSSIBLE WITHOUT IMPORTING ANYTHING FROM THE STOREFRONT, which
 * `@nx/enforce-module-boundaries` forbids: the dashboard's `globals.css` already
 * carries the storefront's colour tokens verbatim (a deliberate copy, with a
 * comment requiring the two to be mirrored) and already loads Schibsted Grotesk
 * and JetBrains Mono under the same CSS variable names. So `text-ink`,
 * `border-line`, `bg-paper` and `font-mono` mean the same thing in both apps.
 * The product page uses no serif, which is the one face the dashboard omits.
 *
 * WHEN THE STOREFRONT'S PAGE CHANGES, THIS MUST CHANGE WITH IT. There is no
 * mechanism that can enforce that across the boundary — which is exactly why it
 * is said here rather than left to be noticed.
 */

export interface PreviewImage {
  readonly url: string;
  readonly alt: string;
}

/** Mirrors the storefront's four stock states and its threshold of 5. */
export type PreviewStock = "soldOut" | "backorder" | "lowStock" | "inStock";

export interface PreviewVariant {
  readonly key: string;
  readonly sku: string;
  /** Null when the variant has no size and no name — the shop shows no picker. */
  readonly label: string | null;
  readonly priceGross: Minor | null;
  readonly compareAtGross: Minor | null;
  readonly imageUrl: string | null;
  readonly stock: PreviewStock;
}

export interface PreviewAddOn {
  readonly id: string;
  readonly name: string;
  readonly priceGross: number | null;
  readonly currency: string | null;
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
  readonly addOns: readonly PreviewAddOn[];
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
  addOns,
}: ProductPreviewDialogProps) {
  const t = useTranslations("admin.productForm");
  const tUi = useTranslations("ui");
  const titleId = useId();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const selected =
    variants.find((variant) => variant.key === selectedKey) ?? variants[0] ?? null;
  const [hero] = images;

  // The storefront's own condition, mirrored: more than one variant AND labels
  // that can tell them apart.
  const showPicker =
    variants.length > 1 && variants.some((variant) => variant.label !== null);

  return (
    <Dialog open={open} onClose={onClose} width="wide" labelledBy={titleId}>
      <div className="border-b border-[var(--separator-weak)] p-[var(--card-p)]">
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
      </div>

      {/* Everything below is the storefront's own markup. `bg-paper` rather than
          the dialog's grouped background, because the shop's page is white. */}
      <div className="bg-paper px-6 py-10 font-sans">
        <div className="grid gap-10 lg:grid-cols-2">
          <div className="relative aspect-square overflow-hidden rounded-lg border border-line bg-surface">
            {hero === undefined ? (
              <div className="flex h-full items-center justify-center font-mono text-sm text-muted2">
                NEXUM LABS
              </div>
            ) : (
              // A staged file is a blob: URL with no intrinsic size known ahead
              // of time, which next/image cannot optimise — and the preview has
              // to work on a draft that has never been uploaded.
              // eslint-disable-next-line @next/next/no-img-element -- see above
              <img src={hero.url} alt={hero.alt} className="h-full w-full object-cover" />
            )}
          </div>

          <div>
            <h1 className="text-3xl font-semibold text-ink">{name}</h1>
            {shortDescription.trim() !== "" && (
              <div className="mt-4 whitespace-pre-line text-muted">{shortDescription}</div>
            )}

            {selected?.priceGross != null && (
              <p className="mt-4 font-mono text-3xl text-ink">
                {formatMoney(selected.priceGross, currency, locale)}
              </p>
            )}
            {selected?.compareAtGross != null &&
              selected.priceGross != null &&
              selected.compareAtGross > selected.priceGross && (
                <p className="mt-1 font-mono text-sm text-muted2 line-through">
                  {formatMoney(selected.compareAtGross, currency, locale)}
                </p>
              )}

            {showPicker && (
              <fieldset className="mt-6">
                <legend className="text-xs font-medium uppercase tracking-widest text-muted2">
                  {t("preview.variantHeading")}
                </legend>
                <div className="mt-3 flex flex-wrap gap-2">
                  {variants.map((variant) => {
                    const active = variant.key === selected?.key;
                    return (
                      <button
                        key={variant.key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelectedKey(variant.key)}
                        className={`flex items-center gap-2 rounded-full border py-1.5 pe-4 ps-1.5 text-sm transition ${
                          active
                            ? "border-accent bg-accent/10 text-accent"
                            : "border-line text-muted"
                        }`}
                      >
                        {variant.imageUrl !== null && (
                          // eslint-disable-next-line @next/next/no-img-element -- see above
                          <img
                            src={variant.imageUrl}
                            alt=""
                            className="h-7 w-7 shrink-0 rounded-full object-cover"
                          />
                        )}
                        <span>{variant.label ?? variant.sku}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}

            {selected !== null && (
              <p className="mt-4 font-mono text-xs uppercase tracking-widest text-muted2">
                {t("preview.refLabel")} {selected.sku} · {t(`preview.${selected.stock}`)}
              </p>
            )}

            <div className="mt-6">
              {/* INERT, and said out loud below it. The shop's own markup, so the
                  weight and rhythm of the buy row are what the shopper will see. */}
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="number"
                  value={1}
                  readOnly
                  aria-label={tUi("close")}
                  tabIndex={-1}
                  className="w-20 rounded border border-line bg-paper px-3 py-3 text-ink"
                />
                <button
                  type="button"
                  disabled
                  className="rounded bg-accent px-6 py-3 text-sm font-medium text-white disabled:opacity-50"
                >
                  {t("preview.addToCart")}
                </button>
              </div>
              <p className="mt-2 text-xs text-muted2">{t("preview.disabledHint")}</p>
            </div>

            <p className="mt-8 border-t border-line pt-6 text-xs text-muted2">
              {t("preview.usageNote")}
            </p>
          </div>
        </div>

        {description.trim() !== "" && (
          <div className="mt-16 max-w-3xl border-t border-line pt-10">
            <h2 className="text-sm font-medium uppercase tracking-widest text-muted2">
              {t("preview.descriptionHeading")}
            </h2>
            {/* Through the same sanitiser the shop applies, so what is drawn here
                is what will be stored and rendered. */}
            <RichTextPreview
              html={description}
              label={t("previewLabel")}
              emptyLabel={t("previewEmpty")}
            />
          </div>
        )}

        {addOns.length > 0 && (
          <section className="mt-16 border-t border-line pt-10">
            <h2 className="text-sm font-medium uppercase tracking-widest text-muted2">
              {t("preview.addOnsHeading")}
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-muted">{t("preview.addOnsIntro")}</p>
            <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {addOns.map((addOn) => (
                <li
                  key={addOn.id}
                  className="flex flex-col rounded-[14px] border border-line bg-paper p-4"
                >
                  <h3 className="text-sm font-medium text-ink">{addOn.name}</h3>
                  {addOn.priceGross !== null && addOn.currency !== null && (
                    <p className="mt-1 font-mono text-sm text-ink">
                      {formatMoney(
                        addOn.priceGross as Minor,
                        addOn.currency as CurrencyCode,
                        locale,
                      )}
                    </p>
                  )}
                  <div className="mt-3">
                    <button
                      type="button"
                      disabled
                      className="rounded bg-accent px-6 py-3 text-sm font-medium text-white disabled:opacity-50"
                    >
                      {t("preview.addToCart")}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Dialog>
  );
}
