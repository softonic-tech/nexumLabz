import type { Locale } from "@nexum/contracts";
import { DEFAULT_STOREFRONT_LOCALE, STOREFRONT_LOCALES } from "@nexum/i18n";

import { absoluteUrl } from "@/lib/site";

/**
 * Pages whose address is a different phrase in every language, because the
 * phrase is the search: "is nexum labs legit", "nexum labs fiable", "nexum labs
 * betrouwbaar". Each one is its own route folder under `[locale]/`, serving its
 * locale only. A locale without its entry does not compile.
 */
export const LOCALIZED_PAGES = {
  legit: {
    en: "/is-nexumlabs-legit",
    es: "/es-nexumlabs-fiable",
    fr: "/est-nexumlabs-fiable",
    nl: "/is-nexumlabs-betrouwbaar",
  },
  labAnalysis: {
    en: "/peptide-lab-analysis",
    es: "/analisis-laboratorio-peptidos",
    fr: "/laboratoire-analyses-peptides",
    nl: "/peptide-labanalyse",
  },
  readCoa: {
    en: "/how-to-read-a-coa",
    es: "/como-leer-un-coa",
    fr: "/comment-lire-un-coa",
    nl: "/coa-lezen",
  },
  verifySupplier: {
    en: "/how-to-verify-a-peptide-supplier",
    es: "/como-verificar-un-proveedor-de-peptidos",
    fr: "/verifier-un-fournisseur-de-peptides",
    nl: "/peptideleverancier-controleren",
  },
} as const satisfies Record<string, Record<Locale, `/${string}`>>;

export type LocalizedPage = keyof typeof LOCALIZED_PAGES;

/** hreflang for a localized page: each locale's own address, plus `x-default`. */
export function localizedPageAlternates(page: LocalizedPage): Record<string, string> {
  const paths = LOCALIZED_PAGES[page];
  return {
    ...Object.fromEntries(
      STOREFRONT_LOCALES.map((locale) => [locale, absoluteUrl(locale, paths[locale])] as const),
    ),
    "x-default": absoluteUrl(DEFAULT_STOREFRONT_LOCALE, paths[DEFAULT_STOREFRONT_LOCALE]),
  };
}
