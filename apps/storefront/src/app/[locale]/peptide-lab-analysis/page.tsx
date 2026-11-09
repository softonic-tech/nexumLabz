import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { z } from "zod";

import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { Link } from "@/i18n/navigation";
import { asArray } from "@/lib/messages";
import { localeAlternates } from "@/lib/site";

interface LabAnalysisPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: LabAnalysisPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "labAnalysis" });
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const alternates = localeAlternates("/peptide-lab-analysis");
  return {
    title: t("meta.title"),
    description: t("meta.description"),
    alternates: {
      ...(alternates[activeLocale] === undefined ? {} : { canonical: alternates[activeLocale] }),
      languages: alternates,
    },
  };
}

const methodItemSchema = z.object({ strong: z.string(), rest: z.string() });

/**
 * « Peptide lab analysis » — page SEO ciblée sur les requêtes « peptide
 * analysis », « laboratoire d'analyse peptides », « análisis de péptidos ».
 * Explique HPLC + LC-MS et pointe vers la page des certificats.
 */
export default async function LabAnalysisPage({ params }: LabAnalysisPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;

  const t = await getTranslations({ locale: activeLocale, namespace: "labAnalysis" });
  const methods = asArray(methodItemSchema, t.raw("methods") as unknown);
  const run = asArray(z.string(), t.raw("run") as unknown);

  return (
    <div className="min-h-screen bg-base">
      <section className="mx-auto max-w-3xl px-6 py-20">
        <header className="mb-10">
          <span className="text-xs uppercase tracking-wide text-muted">{t("eyebrow")}</span>
          <h1 className="mt-2 text-3xl font-semibold text-ink sm:text-4xl">{t("heading")}</h1>
          <p className="mt-4 text-muted">{t("intro")}</p>
        </header>

        <section className="mt-10">
          <h2 className="mb-4 text-xl font-semibold text-ink">{t("methodsSection")}</h2>
          <ul className="space-y-3 text-sm text-muted">
            {methods.map((item) => (
              <li key={item.strong}>
                <strong className="text-ink">{item.strong}</strong> {item.rest}
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-10">
          <h2 className="mb-4 text-xl font-semibold text-ink">{t("labSection")}</h2>
          <p className="text-sm text-muted">{t("lab")}</p>
        </section>

        <section className="mt-10">
          <h2 className="mb-4 text-xl font-semibold text-ink">{t("runSection")}</h2>
          <ul className="list-disc space-y-2 pl-6 text-sm text-muted">
            {run.map((row) => (
              <li key={row}>{row}</li>
            ))}
          </ul>
        </section>

        <p className="mt-10 text-sm text-muted">
          {t("cta.before")}
          <Link href="/coa" className="text-accent underline">
            {t("cta.link")}
          </Link>
          {t("cta.after")}
          <Link href="/faq" className="text-accent underline">
            {t("cta.faqLink")}
          </Link>
          {t("cta.faqAfter")}
        </p>
      </section>
    </div>
  );
}

export function generateStaticParams() {
  return [{ locale: "en" }, { locale: "es" }, { locale: "fr" }, { locale: "nl" }];
}
