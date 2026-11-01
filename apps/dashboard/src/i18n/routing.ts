import { defineRouting } from "next-intl/routing";
import {
  DEFAULT_STOREFRONT_LOCALE,
  STOREFRONT_LOCALES,
  STOREFRONT_LOCALE_PREFIX,
} from "@nexum/i18n";

/**
 * Locale routing — the SAME rule as the storefront's, read from the same
 * `@nexum/i18n` constants rather than duplicated.
 *
 * Same locales, same default, same `as-needed` prefixing, so a customer moving
 * from the shop to their account keeps their language and the URL shape they
 * already learned — and so the storefront's account links
 * (`apps/storefront/src/lib/account.ts`), which build dashboard URLs with the
 * storefront's rule, land on the right language. This used to be a hand-kept
 * copy; when the default moved from Spanish to English (November 2026) a copy
 * would have sent every English customer to a Spanish account area.
 */
export const routing = defineRouting({
  locales: STOREFRONT_LOCALES,
  defaultLocale: DEFAULT_STOREFRONT_LOCALE,
  localePrefix: STOREFRONT_LOCALE_PREFIX,
});
