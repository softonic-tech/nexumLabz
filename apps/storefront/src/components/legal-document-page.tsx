import { z } from "zod";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asArray } from "@/lib/messages";

const sectionSchema = z.object({ heading: z.string(), text: z.string() });

export type LegalDocumentKey = "terms" | "privacy" | "shipping" | "disclaimer" | "notice" | "returns";

export async function LegalDocumentPage({
  locale,
  document,
}: {
  readonly locale: string;
  readonly document: LegalDocumentKey;
}) {
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "legal" });
  const sections = asArray(sectionSchema, t.raw(`${document}.sections`));

  return (
    <div className="min-h-screen bg-base">
      <section className="mx-auto max-w-3xl px-6 py-20">
        <h1 className="reveal mb-10 text-3xl font-semibold text-ink sm:text-4xl" style={{ animationDelay: "0s" }}>
          {t(`${document}.title`)}
        </h1>
        <div className="reveal space-y-8" style={{ animationDelay: "0.1s" }}>
          {sections.map((section) => (
            <section key={section.heading}>
              <h2 className="mb-2 text-lg font-semibold text-ink">{section.heading}</h2>
              <p className="whitespace-pre-line leading-relaxed text-muted">{section.text}</p>
            </section>
          ))}
        </div>
      </section>
    </div>
  );
}
