import { getTranslations } from "next-intl/server";
import { z } from "zod";
import type { Locale } from "@nexum/contracts";

import { FaqAccordion, faqEntrySchema } from "@/components/faq-accordion";
import { localizedPageRoute } from "@/components/localized-page-route";
import { Link } from "@/i18n/navigation";
import { LOCALIZED_PAGES } from "@/lib/localized-pages";
import { asArray } from "@/lib/messages";

const sectionSchema = z.object({
  heading: z.string(),
  paragraphs: z.array(z.string()),
  list: z.array(z.string()).optional(),
});

type Guide = "readCoa" | "verifySupplier";

/**
 * An evergreen guide — "how to read a COA", "how to verify a supplier" — for the
 * informational searches a buyer makes before choosing a store. Copy lives in
 * `guides.<guide>`; its FAQ is also published as FAQPage JSON-LD.
 */
async function GuideView({ guide, locale }: { readonly guide: Guide; readonly locale: Locale }) {
  const t = await getTranslations({ locale, namespace: `guides.${guide}` });
  const sections = asArray(sectionSchema, t.raw("sections"));
  const faq = asArray(faqEntrySchema, t.raw("faq"));
  const other: Guide = guide === "readCoa" ? "verifySupplier" : "readCoa";
  const tOther = await getTranslations({ locale, namespace: `guides.${other}` });

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map((entry) => ({
      "@type": "Question",
      name: entry.question,
      acceptedAnswer: { "@type": "Answer", text: entry.answer },
    })),
  };

  return (
    <div className="min-h-screen bg-base">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema).replace(/</g, "\\u003c") }}
      />
      <article className="mx-auto max-w-3xl px-6 py-20">
        <header className="mb-10">
          <span className="text-xs uppercase tracking-wide text-muted">{t("eyebrow")}</span>
          <h1 className="mt-2 text-3xl font-semibold text-ink sm:text-4xl">{t("heading")}</h1>
          <p className="mt-4 text-muted">{t("intro")}</p>
        </header>

        {sections.map((section) => (
          <section key={section.heading} className="mt-10">
            <h2 className="mb-4 text-xl font-semibold text-ink">{section.heading}</h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph} className="mt-3 text-sm leading-relaxed text-muted">
                {paragraph}
              </p>
            ))}
            {section.list !== undefined && (
              <ul className="mt-3 list-disc space-y-2 pl-6 text-sm text-muted">
                {section.list.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </section>
        ))}

        {faq.length > 0 && (
          <section className="mt-10">
            <FaqAccordion entries={faq} />
          </section>
        )}

        <p className="mt-10 text-sm text-muted">
          {t("cta.before")}
          <Link href="/coa" className="text-accent underline">
            {t("cta.coaLink")}
          </Link>
          {t("cta.middle")}
          <Link href={LOCALIZED_PAGES.legit[locale]} className="text-accent underline">
            {t("cta.legitLink")}
          </Link>
          {t("cta.after")}
        </p>
        <p className="mt-2 text-sm">
          <Link href={LOCALIZED_PAGES[other][locale]} className="text-accent underline">
            {tOther("heading")}
          </Link>
        </p>
      </article>
    </div>
  );
}

export function guideRoute(guide: Guide, locale: Locale) {
  return localizedPageRoute({
    page: guide,
    namespace: `guides.${guide}`,
    locale,
    absoluteTitle: false,
    render: async (pageLocale) => <GuideView guide={guide} locale={pageLocale} />,
  });
}
