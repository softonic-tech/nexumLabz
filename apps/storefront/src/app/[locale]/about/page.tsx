import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { Link } from "@/i18n/navigation";
import { localeAlternates } from "@/lib/site";

interface AboutPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: AboutPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "about" });
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const alternates = localeAlternates("/about");
  return {
    // `absolute`: the title already names the brand (see `legit/page.tsx`).
    title: { absolute: t("meta.title") },
    description: t("meta.description"),
    alternates: {
      ...(alternates[activeLocale] === undefined ? {} : { canonical: alternates[activeLocale] }),
      languages: alternates,
    },
  };
}

/** "About Nexum Labs" — what the company does, where, and what it is not. */
export default async function AboutPage({ params }: AboutPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const t = await getTranslations({ locale: activeLocale, namespace: "about" });

  return (
    <div className="min-h-screen bg-base">
      <section className="mx-auto max-w-3xl px-6 py-20">
        <header className="mb-10">
          <span className="text-xs uppercase tracking-wide text-muted">{t("eyebrow")}</span>
          <h1 className="mt-2 text-3xl font-semibold text-ink sm:text-4xl">{t("heading")}</h1>
          <p className="mt-4 text-muted">{t("intro")}</p>
        </header>

        <section className="mt-10">
          <h2 className="mb-4 text-xl font-semibold text-ink">{t("missionHeading")}</h2>
          <p className="text-sm text-muted">{t("mission")}</p>
        </section>

        <section className="mt-10">
          <h2 className="mb-4 text-xl font-semibold text-ink">{t("whereHeading")}</h2>
          <p className="text-sm text-muted">{t("where")}</p>
        </section>

        <section className="mt-10">
          <h2 className="mb-4 text-xl font-semibold text-ink">{t("notHeading")}</h2>
          <p className="text-sm text-muted">{t("not")}</p>
        </section>

        <p className="mt-10 text-sm text-muted">
          {t("ctaBefore")}
          <Link href="/trust" className="text-accent underline">
            {t("ctaTrust")}
          </Link>
          {t("ctaMiddle")}
          <Link href="/coa" className="text-accent underline">
            {t("ctaCoa")}
          </Link>
          {t("ctaAfter")}
          <Link href="/contact" className="text-accent underline">
            {t("ctaContact")}
          </Link>
          {t("ctaEnd")}
        </p>
      </section>
    </div>
  );
}

export function generateStaticParams() {
  return [{ locale: "en" }, { locale: "es" }, { locale: "fr" }, { locale: "nl" }];
}
