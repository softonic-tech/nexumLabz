import type { Locale } from "@nexum/contracts";
import { isStorefrontLocale, localePathname } from "@nexum/i18n";
import { LOCALIZED_PAGES } from "./localized-pages";
import { productCountries } from "./shipping/served-countries";

/** Le sélecteur reste sur le même contenu quand il existe dans la langue choisie. */
export function localeDestination(pathname: string, current: Locale, next: Locale): string {
  if (pathname === "/products") return pathname + window.location.search;

  for (const guide of Object.values(LOCALIZED_PAGES)) {
    if (guide[current] === pathname) return guide[next];
  }

  const countryProduct = /^\/buy\/([^/]+)\/([^/]+)$/.exec(pathname);
  if (countryProduct && !productCountries(next).some((country) => country.slug === countryProduct[1])) {
    return `/products/${countryProduct[2]}`;
  }

  if (pathname.startsWith("/blog/")) {
    const languages = document.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang][href]');
    // Une navigation en cours peut encore exposer les balises de la page précédente.
    const published = Array.from(languages).filter((link) =>
      isStorefrontLocale(link.hreflang) && new URL(link.href).pathname === localePathname(link.hreflang, pathname),
    );
    if (published.some((link) => link.hreflang === current) && !published.some((link) => link.hreflang === next)) return "/blog";
  }
  return pathname;
}
