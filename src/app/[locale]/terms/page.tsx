import { getTranslations, setRequestLocale } from "next-intl/server";

interface TermsPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: TermsPageProps) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "legal" });
  return { title: t("terms.title") };
}

export default async function TermsPage({ params }: TermsPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations({ locale, namespace: "legal" });
  const tf = await getTranslations({ locale, namespace: "footer" });

  const asArray = <T,>(value: unknown): T[] =>
    Array.isArray(value) ? (value as T[]) : [];
  const sections = asArray<{ heading: string; text: string }>(
    t.raw("terms.sections")
  );

  return (
    <div className="min-h-screen bg-base">
      <section className="mx-auto max-w-3xl px-6 py-20">
        <h1
          className="reveal mb-6 text-3xl font-semibold text-white sm:text-4xl"
          style={{ animationDelay: "0s" }}
        >
          {t("terms.title")}
        </h1>

        <p
          className="reveal mb-10 rounded-lg border border-line bg-surface p-4 text-sm leading-relaxed text-zinc-400"
          style={{ animationDelay: "0.1s" }}
        >
          {tf("disclaimer")}
        </p>

        <div className="reveal space-y-8" style={{ animationDelay: "0.2s" }}>
          {sections.map((section) => (
            <div key={section.heading}>
              <h2 className="mb-2 text-lg font-semibold text-white">
                {section.heading}
              </h2>
              <p className="leading-relaxed text-zinc-400">{section.text}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
