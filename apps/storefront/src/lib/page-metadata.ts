import type { Metadata } from "next";
import type { Locale } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";

import { absoluteUrl, localeAlternates } from "@/lib/site";

/**
 * The share image of every page that has none of its own: the home banner's
 * wide crop, which carries no baked-in text and so reads in every language.
 */
const SHARE_IMAGE = { url: "/banner/hero-desktop.jpg", width: 1672, height: 941 } as const;

const OG_LOCALES: Record<Locale, string> = { en: "en_GB", es: "es_ES", fr: "fr_FR", nl: "nl_NL" };

type OpenGraph = NonNullable<Metadata["openGraph"]>;

interface ShareCardOptions {
  readonly locale: Locale;
  /** The page's canonical URL. */
  readonly url: string;
  readonly title: string;
  readonly description?: string;
}

/**
 * The Open Graph block of a page (Next derives the Twitter card from it).
 *
 * WHOLE, NOT A PATCH OVER THE LAYOUT'S: Next replaces a parent's `openGraph`
 * with the child's rather than merging them, so a page that set only a title
 * would lose the site name and the image. Spread it and override `type` or
 * `images` for a page that has its own.
 */
export function shareCard({ locale, url, title, description }: ShareCardOptions): OpenGraph {
  return {
    type: "website",
    siteName: "Nexum Labs",
    locale: OG_LOCALES[locale],
    url,
    title,
    ...(description === undefined ? {} : { description }),
    images: [SHARE_IMAGE],
  };
}

interface PageMetadataOptions {
  /** The raw `[locale]` segment; an unserved value falls back to the default locale. */
  readonly locale: string;
  /** The page's path, the same in every locale: `/faq`, or `/` for the home page. */
  readonly path: string;
  readonly title: string;
  readonly description?: string;
  /** True when the title already names the brand, so the layout template is skipped. */
  readonly absoluteTitle?: boolean;
}

/**
 * Title, description, canonical, hreflang and share card for a page whose path
 * is the same in every locale.
 *
 * ONE PLACE, because a page that sets only a title inherits the layout's
 * description and no canonical at all — which is how the home page, the FAQ and
 * the legal pages each shipped as four undeclared translations of one another.
 */
export function pageMetadata({ locale, path, title, description, absoluteTitle }: PageMetadataOptions): Metadata {
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const canonical = absoluteUrl(activeLocale, path);
  const summary = description === undefined ? {} : { description: fitDescription(description) };
  return {
    title: absoluteTitle === true ? { absolute: title } : title,
    ...summary,
    alternates: { canonical, languages: localeAlternates(path) },
    openGraph: shareCard({ locale: activeLocale, url: canonical, title, ...summary }),
  };
}

/** Past this, a search engine cuts the description itself, mid-word. */
const DESCRIPTION_MAX = 160;

/** `text`, cut at the last whole word that fits when it is too long for a result. */
export function fitDescription(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= DESCRIPTION_MAX) return trimmed;
  const cut = trimmed.slice(0, DESCRIPTION_MAX - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.–—-]+$/, "")}…`;
}
