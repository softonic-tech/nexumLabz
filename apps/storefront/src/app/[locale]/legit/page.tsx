import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { z } from "zod";

import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";
import { FaqAccordion, faqEntrySchema } from "@/components/faq-accordion";
import { Link } from "@/i18n/navigation";
import { asArray } from "@/lib/messages";
import { localeAlternates, siteOrigin } from "@/lib/site";

interface LegitPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: LegitPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "legit" });
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;
  const alternates = localeAlternates("/legit");
  return {
    title: t("meta.title"),
    description: t("meta.description"),
    alternates: {
      ...(alternates[activeLocale] === undefined ? {} : { canonical: alternates[activeLocale] }),
      languages: alternates,
    },
  };
}

const provenItemSchema = z.object({ strong: z.string(), rest: z.string() });

/**
 * « Is Nexum Labs legit? » — page de réassurance marque, servie dans les quatre
 * langues à la même URL `/legit` (`/es/legit`, `/fr/legit`, `/nl/legit`). Le
 * contenu est entièrement localisé par `messages/<locale>.json#legit` et le
 * balisage FAQ est publié en JSON-LD pour un rich snippet.
 */
export default async function LegitPage({ params }: LegitPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const activeLocale = isStorefrontLocale(locale) ? locale : DEFAULT_STOREFRONT_LOCALE;

  const t = await getTranslations({ locale: activeLocale, namespace: "legit" });
  const faqItems = asArray(faqEntrySchema, t.raw("faq") as unknown);
  const proven = asArray(provenItemSchema, t.raw("proven") as unknown);
  const verifySteps = asArray(z.string(), t.raw("verifySteps") as unknown);
  const compliance = asArray(z.string(), t.raw("compliance") as unknown);

  const origin = new URL(siteOrigin()).host;
  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqItems.map((entry) => ({
      "@type": "Question",
      name: entry.question,
      acceptedAnswer: { "@type": "Answer", text: entry.answer },
    })),
  };

  return (
    <div className="min-h-screen bg-base">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(faqSchema).replace(/</g, "\\u003c"),
        }}
      />

      <section className="mx-auto max-w-3xl px-6 py-20">
        <header className="mb-10">
          <span className="text-xs uppercase tracking-wide text-muted">{t("eyebrow")}</span>
          <h1 className="mt-2 text-3xl font-semibold text-ink sm:text-4xl">{t("heading")}</h1>
          <p className="mt-4 text-muted">{t("intro")}</p>
        </header>

        <section className="mt-10">
          <h2 className="mb-4 text-xl font-semibold text-ink">{t("provenSection")}</h2>
          <ul className="space-y-2 text-sm text-muted">
            {proven.map((item) => (
              <li key={item.strong}>
                <strong className="text-ink">{item.strong}</strong> {item.rest}
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-10">
          <h2 className="mb-4 text-xl font-semibold text-ink">{t("faqSection")}</h2>
          <FaqAccordion entries={faqItems} />
        </section>

        <section className="mt-10">
          <h2 className="mb-4 text-xl font-semibold text-ink">{t("verifySection")}</h2>
          <ol className="list-decimal space-y-2 pl-6 text-sm text-muted">
            {verifySteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p className="mt-4 text-sm text-muted">
            {t("verifyFooter.before")}
            <Link href="/contact" className="text-accent underline">
              {t("verifyFooter.link")}
            </Link>
            {t("verifyFooter.after")}
          </p>
        </section>

        <section className="mt-10">
          <h2 className="mb-4 text-xl font-semibold text-ink">{t("complianceSection")}</h2>
          <ul className="list-disc space-y-2 pl-6 text-sm text-muted">
            {compliance.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-muted">
            {t("complianceFooter.before")}
            <Link href="/notice" className="text-accent underline">
              {t("complianceFooter.legal")}
            </Link>
            {t("complianceFooter.middle1")}
            <Link href="/privacy" className="text-accent underline">
              {t("complianceFooter.privacy")}
            </Link>
            {t("complianceFooter.middle2")}
            <Link href="/terms" className="text-accent underline">
              {t("complianceFooter.terms")}
            </Link>
            {t("complianceFooter.after")}
          </p>
        </section>

        <section className="mt-10">
          <h2 className="mb-4 text-xl font-semibold text-ink">{t("officialSection")}</h2>
          <p className="text-sm text-muted">
            {t("official.before")}
            <strong className="text-ink">{origin}</strong>
            {t("official.after")}
          </p>
        </section>

        <p className="mt-10 text-sm text-muted">
          {t("more.before")}
          <Link href="/coa" className="text-accent underline">
            {t("more.coa")}
          </Link>
          {t("more.middle1")}
          <Link href="/contact" className="text-accent underline">
            {t("more.contact")}
          </Link>
          {t("more.middle2")}
          <Link href="/faq" className="text-accent underline">
            {t("more.faq")}
          </Link>
          {t("more.after")}
        </p>
      </section>
    </div>
  );
}

/* Pré-rendue pour toutes les langues : `generateStaticParams` évite un rendu à
   la volée sur un contenu entièrement statique. */
export function generateStaticParams() {
  return [{ locale: "en" }, { locale: "es" }, { locale: "fr" }, { locale: "nl" }];
}
