"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import type { CartItem, Promotion } from "@nexum/contracts";

import { clock, remainingUntil, type Remaining } from "@/lib/promo/countdown";

/**
 * The 2x1 ("Black Month") on screen: the home-page banner, the product-page
 * notice, the cart's strip and its FREE lines.
 *
 * DISPLAY ONLY. Which units are free is decided by the API (`CartItem.
 * freeQuantity`, the order's zero-priced lines); nothing here computes a gift
 * or a price. The promotion itself comes from `GET /v1/promotions/current` or
 * from `Cart.promotion`, and every countdown counts to its real `endsAt`.
 */

/**
 * Time left until `endsAt`, ticking each second; null before mount (so the
 * server render and hydration agree) and once it has ended.
 */
function useRemaining(endsAt: string): { readonly mounted: boolean; readonly remaining: Remaining | null } {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return { mounted: now !== null, remaining: now === null ? null : remainingUntil(endsAt, now) };
}

function GiftIcon({ className = "" }: { readonly className?: string }) {
  return (
    <span aria-hidden="true" className={className}>
      🎁
    </span>
  );
}

export interface PromoBannerProps {
  readonly promotion: Promotion;
}

/** The home page's opening box. Hides itself the moment the promotion ends. */
export function PromoBanner({ promotion }: PromoBannerProps) {
  const t = useTranslations("promo");
  const { mounted, remaining } = useRemaining(promotion.endsAt);
  if (mounted && remaining === null) return null;

  return (
    <section data-testid="promo-banner" aria-labelledby="promo-banner-title" className="wrap pt-4">
      <div className="rounded-2xl bg-gradient-to-r from-accent to-accent-bright px-5 py-5 text-center text-white shadow-lg sm:px-8">
        <p className="flex items-center justify-center gap-2 text-[11px] font-semibold uppercase tracking-[0.3em] text-white/85">
          <GiftIcon className="tracking-normal" />
          {t("eyebrow")}
        </p>
        <h2 id="promo-banner-title" className="mt-1 text-3xl font-extrabold tracking-tight sm:text-4xl">
          {t("title")}
        </h2>
        <p className="mt-1 text-sm font-medium uppercase tracking-widest text-white/90">{t("subtitle")}</p>
        {remaining !== null && (
          <p
            data-testid="promo-countdown"
            className="mt-3 inline-flex flex-wrap items-center justify-center gap-2 rounded-full bg-white/15 px-4 py-1.5 text-sm"
          >
            <span className="text-white/85">{t("endsIn")}</span>
            <span className="font-figure font-semibold tabular-nums">
              {remaining.days > 0 && `${t("days", { count: remaining.days })} · `}
              {clock(remaining)}
            </span>
          </p>
        )}
        <p className="mt-2 text-[11px] italic text-white/75">{t("footnote")}</p>
      </div>
    </section>
  );
}

/** Under the price on a product page: the free unit, said plainly. */
export function PromoProductNotice() {
  const t = useTranslations("promo");
  return (
    <p
      data-testid="promo-product-notice"
      className="mt-3 flex items-start gap-2 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-sm text-ink"
    >
      <GiftIcon />
      <span>{t("productNotice")}</span>
    </p>
  );
}

/** The cart's one-line reminder, above its lines. */
export function CartPromoStrip() {
  const t = useTranslations("promo");
  return (
    <p
      data-testid="cart-promo-strip"
      className="mt-4 flex items-center gap-2 rounded-lg bg-accent/10 px-3 py-2 text-xs font-medium text-accent-ink"
    >
      <GiftIcon />
      {t("cartStrip")}
    </p>
  );
}

function FreeBadge() {
  const t = useTranslations("promo");
  return (
    <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
      {t("free")}
    </span>
  );
}

function Thumb({ item, size }: { readonly item: CartItem; readonly size: 12 | 16 }) {
  const box = size === 12 ? "h-12 w-12" : "h-16 w-16";
  return (
    <div className={`relative ${box} shrink-0 overflow-hidden rounded border border-line bg-surface`}>
      {item.imageUrl && (
        <Image src={item.imageUrl} alt={item.name} fill className="object-cover" sizes={size === 12 ? "48px" : "64px"} />
      )}
    </div>
  );
}

export interface FreeCartLineProps {
  /** A line with `freeQuantity > 0`. */
  readonly item: CartItem;
  /** The drawer's tighter row, or the cart page's. */
  readonly compact?: boolean;
}

/** The free units of one line, right under it: no stepper, no remove, FREE. */
export function FreeCartLine({ item, compact = false }: FreeCartLineProps) {
  const t = useTranslations("promo");
  return (
    <li
      data-testid="free-cart-line"
      className={`flex items-center gap-3 bg-accent/5 ${compact ? "py-4" : "gap-4 p-4"}`}
    >
      <Thumb item={item} size={16} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm text-ink">
          <span className="truncate">{item.name}</span>
          <FreeBadge />
        </p>
        {item.variantName && <p className="truncate text-xs text-muted2">{item.variantName}</p>}
        <p className="mt-1 text-xs text-accent-ink">{t("freeLine", { count: item.freeQuantity })}</p>
      </div>
      <span className="text-sm font-semibold uppercase text-accent">{t("free")}</span>
    </li>
  );
}

export interface FreeCartPackProps {
  /** One pack instance's lines; those with `freeQuantity > 0` are the free pack. */
  readonly items: readonly CartItem[];
}

/** A pack's free copy, as a pack of its own under the bought one. */
export function FreeCartPack({ items }: FreeCartPackProps) {
  const t = useTranslations("promo");
  const free = items.filter((item) => item.freeQuantity > 0);
  if (free.length === 0) return null;
  return (
    <li data-testid="free-cart-pack" className="py-4">
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-accent">
          {t("freePack")}
          <FreeBadge />
        </span>
      </div>
      <ul className="grid gap-3 rounded-[12px] border border-accent/30 bg-accent/5 p-3">
        {free.map((item) => (
          <li key={item.id} className="flex gap-3">
            <Thumb item={item} size={12} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-ink">{item.name}</p>
              {item.variantName && <p className="truncate text-xs text-muted2">{item.variantName}</p>}
              <p className="mt-0.5 text-xs text-muted2">×{item.freeQuantity}</p>
            </div>
            <span className="text-sm font-semibold uppercase text-accent">{t("free")}</span>
          </li>
        ))}
      </ul>
    </li>
  );
}
