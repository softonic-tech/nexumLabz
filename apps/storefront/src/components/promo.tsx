"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useFormatter, useTranslations } from "next-intl";
import type { CartItem, Promotion } from "@nexum/contracts";

import { Link } from "@/i18n/navigation";
import { remainingUntil, type Remaining } from "@/lib/promo/countdown";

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

/** Two digits for the countdown, or a placeholder until the clock is known. */
function pad(value: number | undefined): string {
  return value === undefined ? "--" : String(value).padStart(2, "0");
}

/**
 * The home page's opening banner — the client's chosen "Black Month" design
 * (2026-11-17): a royal-blue panel with the tilted BLACK / MONTH, a navy
 * diagonal panel with the framed 2×1, the live countdown and the way in.
 * Styles live in `globals.css` (`.bm*`), on the site's own colour variables.
 * Hides itself the moment the promotion ends.
 */
export function PromoBanner({ promotion }: PromoBannerProps) {
  const t = useTranslations("promo");
  const format = useFormatter();
  const { mounted, remaining } = useRemaining(promotion.endsAt);
  if (mounted && remaining === null) return null;

  const units = [
    { key: "days", value: pad(remaining?.days), label: t("unitDays") },
    { key: "hours", value: pad(remaining?.hours), label: t("unitHours") },
    { key: "minutes", value: pad(remaining?.minutes), label: t("unitMinutes") },
    { key: "seconds", value: pad(remaining?.seconds), label: t("unitSeconds") },
  ];
  // Pinned to the shop's own time zone, so the server render and the browser
  // agree and every visitor reads the same deadline.
  const until = format.dateTime(new Date(promotion.endsAt), {
    day: "numeric",
    month: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Madrid",
  });

  return (
    <section data-testid="promo-banner" aria-labelledby="promo-banner-title" className="bm wrap">
      <div className="bm__card">
        <div className="bm__left">
          <svg aria-hidden="true" className="bm__d bm__d-zig" width="44" height="12" viewBox="0 0 44 12">
            <path className="bm__deco-sky" d="M2 10 l8 -8 l8 8 l8 -8 l8 8 l8 -8" />
          </svg>
          <svg aria-hidden="true" className="bm__d bm__d-tri" width="16" height="14" viewBox="0 0 16 14">
            <path className="bm__deco-navy" d="M1 2 l13 3 l-9 8 z" />
          </svg>
          <svg aria-hidden="true" className="bm__d bm__d-dots" width="26" height="16" viewBox="0 0 26 16">
            <g className="bm__deco-sky-fill">
              <circle cx="3" cy="3" r="2" /><circle cx="13" cy="3" r="2" /><circle cx="23" cy="3" r="2" />
              <circle cx="3" cy="13" r="2" /><circle cx="13" cy="13" r="2" /><circle cx="23" cy="13" r="2" />
            </g>
          </svg>

          <h2 id="promo-banner-title" className="bm__title">
            <span className="bm__black">{t("titleTop")}</span>
            <span className="bm__month">{t("titleBottom")}</span>
          </h2>
          <p className="bm__pitch">
            <span className="bm__special">{t("special")}</span>
            <span className="bm__tagline">{t("tagline")}</span>
          </p>
        </div>

        <div className="bm__right">
          <svg aria-hidden="true" className="bm__d bm__d-rings" width="96" height="96" viewBox="0 0 96 96">
            <circle className="bm__deco-ring" cx="48" cy="48" r="14" />
            <circle className="bm__deco-ring" cx="48" cy="48" r="26" />
            <circle className="bm__deco-ring" cx="48" cy="48" r="38" />
          </svg>
          <svg aria-hidden="true" className="bm__d bm__d-tri2" width="14" height="14" viewBox="0 0 14 14">
            <path className="bm__deco-mid" d="M2 4 l10 -3 l-1 11 z" />
          </svg>

          <p className="bm__frame">
            <span className="bm__tab">{t("allProducts")}</span>
            <span className="bm__deal">2×1</span>
          </p>

          <div className="bm__side">
            <div className="bm__count" data-testid="promo-countdown">
              <span className="bm__ends">{t("endsIn")}</span>
              <span className="bm__units">
                {units.map((unit) => (
                  <span key={unit.key} className="bm__unit">
                    <span className="bm__num">{unit.value}</span>
                    <span className="bm__lbl">{unit.label}</span>
                  </span>
                ))}
              </span>
            </div>
            <Link href="/products" className="bm__cta">
              {t("cta")}
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12h14" />
                <path d="m13 6 6 6-6 6" />
              </svg>
            </Link>
            <p className="bm__note">
              {t("until", { date: until })} · {t("footnote")}
            </p>
          </div>
        </div>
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
