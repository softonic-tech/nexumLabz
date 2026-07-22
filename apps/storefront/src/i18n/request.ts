import { getRequestConfig } from "next-intl/server";
import { hasLocale } from "next-intl";
import { routing } from "./routing";
import { loadMessages } from "./messages";

/**
 * Per-request next-intl configuration.
 *
 * The catalog is loaded through `./messages`, which imports the JSON statically
 * and validates it. The previous inline
 * `` (await import(`../../messages/${locale}.json`)).default `` was `any` twice
 * over — an unresolvable specifier, then a member access on the result — so the
 * whole user-facing string catalog entered the app unchecked. See that module
 * for the full reasoning; the important part here is that this file no longer
 * hides a dynamic specifier that neither tsc nor eslint can follow.
 */
export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  return { locale, messages: loadMessages(locale) };
});
