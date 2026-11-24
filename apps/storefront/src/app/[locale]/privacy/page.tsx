import { z } from "zod";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { asArray } from "@/lib/messages";
import { pageMetadata } from "@/lib/page-metadata";

const contentBlockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("paragraph"), text: z.string() }),
  z.object({ type: z.literal("list"), items: z.array(z.string()) }),
]);
const sectionSchema = z.object({
  heading: z.string(),
  text: z.string().optional(),
  content: z.array(contentBlockSchema).optional(),
});

interface PrivacyPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PrivacyPageProps) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "legal" });
  return pageMetadata({ locale, path: "/privacy", title: t("privacy.title"), description: t("privacy.description") });
}

export default async function PrivacyPage({ params }: PrivacyPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations({ locale, namespace: "legal" });

  const sections = asArray(sectionSchema, t.raw("privacy.sections"));
  const updatedAt = t("privacy.updatedAt");

  return (
    <div className="min-h-screen bg-base">
      <section className="mx-auto max-w-7xl px-6 py-20">
        <header className="mx-auto mb-12 max-w-3xl">
          <h1
            className="reveal mb-3 text-3xl font-semibold text-ink sm:text-4xl"
            style={{ animationDelay: "0s" }}
          >
            {t("privacy.title")}
          </h1>
          <p className="text-sm leading-relaxed text-muted">{updatedAt}</p>
        </header>

        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[19rem_minmax(0,1fr)] lg:gap-12">
          <nav
            aria-label={t("privacy.contentsHeading")}
            className="rounded-3xl border border-line bg-paper p-5 shadow-sm sm:p-7 lg:sticky lg:top-28 lg:max-h-[calc(100vh-8rem)] lg:overflow-y-auto"
          >
            <h2 className="mb-4 text-lg font-semibold text-ink">{t("privacy.contentsHeading")}</h2>
            <ol className="space-y-1.5">
              {sections.map((section, index) => (
                <li key={section.heading}>
                  <a
                    className="block rounded-xl px-3 py-2.5 text-muted transition-colors hover:bg-surface hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    href={`#privacy-section-${index + 1}`}
                  >
                    {section.heading}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <div className="reveal space-y-8" style={{ animationDelay: "0.1s" }}>
            {sections.map((section, index) => (
              <div id={`privacy-section-${index + 1}`} key={section.heading} className="scroll-mt-24">
                <h2 className="mb-2 text-lg font-semibold text-ink">
                  {section.heading}
                </h2>
                {section.content ? (
                  <div className="space-y-4">
                    {section.content.map((block, blockIndex) => (
                      block.type === "paragraph" ? (
                        <p key={`${section.heading}-paragraph-${blockIndex}`} className="leading-relaxed text-muted">
                          {block.text}
                        </p>
                      ) : (
                        <ul key={`${section.heading}-list-${blockIndex}`} className="list-disc space-y-2 pl-6 leading-relaxed text-muted">
                          {block.items.map((item) => <li key={item}>{item}</li>)}
                        </ul>
                      )
                    ))}
                  </div>
                ) : (
                  <p className="leading-relaxed text-muted">{section.text}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
