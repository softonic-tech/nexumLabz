import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { Locale } from "@nexum/contracts";
import { isStorefrontLocale } from "@nexum/i18n";

import { permanentRedirect } from "@/i18n/navigation";
import { LOCALIZED_PAGES, localizedPageAlternates, type LocalizedPage } from "@/lib/localized-pages";
import { shareCard } from "@/lib/page-metadata";
import { absoluteUrl } from "@/lib/site";

interface RouteProps {
  params: Promise<{ locale: string }>;
}

interface LocalizedPageRouteOptions {
  readonly page: LocalizedPage;
  /** Message namespace holding `meta.title` and `meta.description`. */
  readonly namespace: string;
  /** The one locale this route folder serves. */
  readonly locale: Locale;
  /** True when the title already names the brand, so the layout template is skipped. */
  readonly absoluteTitle: boolean;
  readonly render: (locale: Locale) => Promise<ReactNode>;
}

/**
 * The page and metadata for ONE locale's folder of a localized page
 * (`LOCALIZED_PAGES`). The folder exists under every locale prefix, so a request
 * in another locale — `/fr/is-nexumlabs-legit` — is sent to that locale's own
 * address rather than served as a duplicate.
 */
export function localizedPageRoute(options: LocalizedPageRouteOptions) {
  async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations({ locale: options.locale, namespace: options.namespace });
    const alternates = localizedPageAlternates(options.page);
    const title = t("meta.title");
    const description = t("meta.description");
    const canonical = absoluteUrl(options.locale, LOCALIZED_PAGES[options.page][options.locale]);
    return {
      title: options.absoluteTitle ? { absolute: title } : title,
      description,
      alternates: { canonical, languages: alternates },
      openGraph: shareCard({ locale: options.locale, url: canonical, title, description }),
    };
  }

  async function Page({ params }: RouteProps) {
    const { locale } = await params;
    if (locale !== options.locale) {
      if (!isStorefrontLocale(locale)) notFound();
      permanentRedirect({ href: LOCALIZED_PAGES[options.page][locale], locale });
    }
    setRequestLocale(options.locale);
    return options.render(options.locale);
  }

  return { generateMetadata, Page };
}
