import { z } from "zod";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { FaqAccordion } from "@/components/faq-accordion";
import { asArray } from "@/lib/messages";

const faqEntrySchema = z.object({ question: z.string(), answer: z.string() });

interface FaqPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: FaqPageProps) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "faq" });
  return { title: t("title") };
}

export default async function FaqPage({ params }: FaqPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations({ locale, namespace: "faq" });

  const entries = asArray(faqEntrySchema, t.raw("items"));

  return (
    <div className="min-h-screen bg-base">
      <section className="mx-auto max-w-3xl px-6 py-20">
        <h1
          className="reveal mb-10 text-3xl font-semibold text-ink sm:text-4xl"
          style={{ animationDelay: "0s" }}
        >
          {t("title")}
        </h1>
        <div className="reveal" style={{ animationDelay: "0.1s" }}>
          <FaqAccordion entries={entries} />
        </div>
      </section>
    </div>
  );
}
