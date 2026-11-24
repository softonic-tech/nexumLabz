import { defineRouting } from "next-intl/routing";
import {
  DEFAULT_STOREFRONT_LOCALE,
  STOREFRONT_LOCALES,
  STOREFRONT_LOCALE_PREFIX,
} from "@nexum/i18n";

/**
 * The values come from `@nexum/i18n` rather than being written inline, because
 * the API builds storefront URLs too — the Whop `redirect_url` a paying
 * customer lands on is minted server-side. While this file was the only
 * declaration of the prefix rule the API guessed at it and shipped an
 * unlocalised return URL. Feeding both sides from one constant removes the
 * possibility instead of documenting it.
 */
export const routing = defineRouting({
  locales: STOREFRONT_LOCALES,
  defaultLocale: DEFAULT_STOREFRONT_LOCALE,
  // Le HTML et le sitemap connaissent les traductions publiées et leurs véritables adresses.
  alternateLinks: false,
  localePrefix: STOREFRONT_LOCALE_PREFIX,
});
