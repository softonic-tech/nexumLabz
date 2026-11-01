import type {
  Category,
  Locale,
  MediaAsset,
  PublicProduct,
  PublicProductVariant,
} from "@nexum/contracts";
import { CONTENT_SOURCE_LOCALE } from "@nexum/i18n";
import { formatMoney } from "@nexum/money";

/**
 * Turning a `PublicProduct` into things a component can render.
 *
 * WHY THIS FILE EXISTS. The platform API models copy the way a bilingual store
 * has to: `translations` is an ARRAY of per-locale rows, and `media[].alt`,
 * `category.name` and `variant.name` are per-locale RECORDS. Nothing in the
 * payload is "the name" — resolving one is a decision, and it is the same
 * decision on the home page, the catalog index, the bundles page, the product
 * card, the vial rail and the detail page. Three different pages had already
 * grown three byte-similar copies of `pickTranslation` before this file existed;
 * a fourth would have been the one that quietly fell back differently.
 *
 * THE FALLBACK CHAIN IS THE POINT: active locale → Spanish (the default) → the
 * first row that exists. A product with copy in only one language must still
 * render. A missing English translation is a content gap for an editor to fill,
 * not a 404 and not an empty `<h1>`.
 *
 * EVERY FUNCTION HERE IS PURE and takes the locale as an argument. None of them
 * read a provider, a cookie or `useLocale`, so they are callable from a server
 * component, a client component and a test with no setup — and a card that
 * renders the wrong language is a wrong argument at one call site rather than
 * ambient state.
 */

/**
 * Resolve a per-locale record (`{ es: "Creatina", en: "Creatine" }`).
 *
 * Returns `null` rather than `""` when nothing matches: an empty string renders
 * as a silently blank label, whereas `null` forces the caller to name its own
 * fallback (a slug, an SKU) at the point where it knows what a sensible one is.
 */
export function pickLocaleText(
  values: Readonly<Partial<Record<Locale, string>>>,
  locale: Locale,
): string | null {
  return values[locale] ?? values[CONTENT_SOURCE_LOCALE] ?? null;
}

/**
 * The copy row for the active locale, under the fallback chain above — a
 * product's, or anything else carrying per-locale rows (a certificate's linked
 * product names).
 */
export function pickTranslation<T extends { readonly locale: Locale }>(
  owner: { readonly translations: readonly T[] },
  locale: Locale,
): T | undefined {
  return (
    owner.translations.find((entry) => entry.locale === locale) ??
    owner.translations.find((entry) => entry.locale === CONTENT_SOURCE_LOCALE) ??
    owner.translations.at(0)
  );
}

/**
 * A product's display name, falling back to its slug.
 *
 * The slug is a deliberate last resort: it is always present, always unique and
 * always recognisable to whoever has to fix the missing translation. An empty
 * heading is not.
 */
export function productName(product: PublicProduct, locale: Locale): string {
  return pickTranslation(product, locale)?.name ?? product.slug;
}

/**
 * The image to lead with.
 *
 * Sorted by `sortOrder` rather than trusting array position, so a gallery an
 * admin reordered does not depend on how the API happened to serialise it.
 * `toSorted` is avoided — the storefront targets ES2017 — hence the copy.
 */
export function primaryMedia(product: PublicProduct): MediaAsset | undefined {
  return [...product.media].sort((a, b) => a.sortOrder - b.sortOrder).at(0);
}

/**
 * The image the DETAIL HERO leads with once a shopper has CHOSEN a variant.
 *
 * `variant.image ?? primaryMedia(product)` — the variant's own photo when it has
 * one, the gallery's primary when it does not, because only some variants of a
 * product are ever photographed and a blank hero is not an answer.
 *
 * IT LIVES HERE, next to `primaryMedia`, for the reason at the top of this file:
 * it is a fallback DECISION, and the same decision inlined in a component is how
 * two surfaces start disagreeing about which picture a product is.
 *
 * `primaryMedia` is deliberately NOT widened to take a variant. Its other call
 * sites — the card, the vial rail, the best-sellers carousel, the OG share image
 * — render a product in a grid or a share card, where there is no selected
 * variant at all; a parameter they could only ever pass `undefined` to would be
 * a lie about what they know.
 */
export function variantMedia(
  product: PublicProduct,
  variant: PublicProductVariant | undefined,
): MediaAsset | undefined {
  // `image` is nullable on the contract and the variant itself may be absent, so
  // `??` covers both null and undefined in one step.
  return variant?.image ?? primaryMedia(product);
}

/** Alt text for a media asset in the active locale; `fallback` when it has none. */
export function mediaAlt(
  media: MediaAsset | undefined,
  locale: Locale,
  fallback: string,
): string {
  if (media === undefined) return fallback;
  const alt = pickLocaleText(media.alt, locale);
  return alt !== null && alt.length > 0 ? alt : fallback;
}

/** A category's name in the active locale, falling back to its slug. */
export function categoryName(category: Category, locale: Locale): string {
  return pickLocaleText(category.name, locale) ?? category.slug;
}

/**
 * Can this variant actually be bought right now?
 *
 * `allowBackorder` is the difference between "sold out" and "ships in two
 * weeks", and only the API knows which. Reading `available > 0` alone would hide
 * every backorderable variant from the buy button.
 */
export function isPurchasable(variant: PublicProductVariant): boolean {
  return variant.isActive && (variant.inventory.available > 0 || variant.inventory.allowBackorder);
}

/**
 * Variants a shopper may be offered, in a STABLE order.
 *
 * Inactive variants are dropped: they are discontinued SKUs kept for order
 * history, not choices. Sorted by price so a size picker reads cheapest-first
 * instead of in insertion order, and by SKU as a tiebreak so two equally priced
 * variants do not swap places between renders (which would make a selected
 * option jump under the cursor).
 */
export function purchasableVariants(
  product: PublicProduct,
): readonly PublicProductVariant[] {
  return [...product.variants]
    .filter((variant) => variant.isActive)
    .sort((a, b) => a.price.gross - b.price.gross || a.sku.localeCompare(b.sku));
}

/**
 * The variant a product-level surface (card, rail, "from" price) speaks for.
 *
 * Prefers something actually buyable, then any active variant — so a sold-out
 * product still shows its price rather than a dash — then the first row at all.
 * `undefined` is reachable only if the contract's `variants.min(1)` were
 * violated; callers render without a price rather than assert.
 */
export function primaryVariant(product: PublicProduct): PublicProductVariant | undefined {
  const active = purchasableVariants(product);
  return active.find(isPurchasable) ?? active.at(0) ?? product.variants.at(0);
}

/**
 * The headline price: the primary variant's VAT-INCLUSIVE gross.
 *
 * `gross` and not `net`, because EU consumer prices are displayed VAT-inclusive
 * (Price Indication Directive), and through `@nexum/money` because the amount is
 * integer minor units — dividing by 100 at a call site is how a JPY or KWD price
 * silently renders wrong by two orders of magnitude.
 */
export function productPrice(product: PublicProduct, locale: Locale): string | null {
  const variant = primaryVariant(product);
  if (!variant) return null;
  return formatMoney(variant.price.gross, variant.price.currency, locale);
}

/**
 * A variant's option label ("10 mg"), or `null` for a single-variant product.
 *
 * Null is the contract's own signal that the product has nothing to choose
 * between, so a picker can decide not to render at all rather than showing one
 * button labelled with the product's own name.
 */
export function variantLabel(variant: PublicProductVariant, locale: Locale): string | null {
  if (variant.name === null) return null;
  return pickLocaleText(variant.name, locale) ?? variant.sku;
}

/**
 * The catalogue reference shown on a specimen-label card.
 *
 * The SKU, not the id. Ids are UUIDs now — the Woo-era card rendered
 * `REF 0047` from a numeric product id, which has no successor and would have
 * become `REF 3f2b8c1a-…` truncated to noise. The SKU is the number the lab, the
 * invoice and the support inbox already use.
 */
export function productRef(product: PublicProduct): string | null {
  return primaryVariant(product)?.sku ?? null;
}

// ---------------------------------------------------------------------------
// Blog posts — spec 2026-09-24 §8.
//
// THE ONE DELIBERATE EXCEPTION TO THE FALLBACK CHAIN ABOVE, and it lives here
// so the exception is visible next to the rule. Product copy falls back
// active locale → es → first row, because a product with no English name is
// still a product an English visitor can buy. A blog post is not: decision D8c
// says a post may exist in Spanish only and is then OMITTED from `/en`, not
// shown in Spanish under an English URL. So a post's translation resolves to
// the active locale EXACTLY, or to nothing — and "nothing" means the caller
// renders a 404 or leaves the card out.
// ---------------------------------------------------------------------------

/** A post's copy in exactly this locale, or undefined (D8c — no fallback). */
export function blogTranslation<T extends { readonly locale: Locale }>(
  post: { readonly translations: readonly T[] },
  locale: Locale,
): T | undefined {
  return post.translations.find((entry) => entry.locale === locale);
}

/** The locales a post exists in — its hreflang alternates and sitemap entries. */
export function blogLocales(post: {
  readonly translations: readonly { readonly locale: Locale }[];
}): readonly Locale[] {
  return post.translations.map((entry) => entry.locale);
}

/**
 * A post's publication date for display ("24 sept 2026" / "24 Sept 2026").
 *
 * The time zone is PINNED to the store's own (Madrid), never the runtime's:
 * a post published at 00:30 Madrid time is the previous day in UTC, and a card
 * rendered on a UTC server but hydrated in a Madrid browser would otherwise
 * disagree about which day it was.
 */
export function formatPostDate(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(languageTag(locale), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/Madrid",
  }).format(new Date(iso));
}

/** The Intl language tag for a storefront locale. */
export function languageTag(locale: Locale): string {
  return locale === "es" ? "es-ES" : locale === "fr" ? "fr-FR" : locale === "nl" ? "nl-NL" : "en-GB";
}

/** A measured purity for display: 99.74 → "99,74 %" (es) / "99.74%" (en). */
export function formatPurity(percent: number, locale: Locale): string {
  return new Intl.NumberFormat(languageTag(locale), {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(percent / 100);
}
