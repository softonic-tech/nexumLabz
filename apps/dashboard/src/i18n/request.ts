import { getRequestConfig } from "next-intl/server";
import { hasLocale } from "next-intl";
import { routing } from "./routing";

/**
 * Per-request locale + message resolution.
 *
 * The template-literal import is invisible to both tsc and eslint, so nothing
 * but a running page proves `messages/<locale>.json` exists. That is precisely
 * the failure mode spec §16 R1 calls out for the storefront move: typecheck and
 * lint stay green while every page 500s. The e2e smoke test asserting Spanish
 * copy at `/` and English at `/en` is what actually covers this line.
 */
export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  return { locale, messages: (await import(`../../messages/${locale}.json`)).default };
});
