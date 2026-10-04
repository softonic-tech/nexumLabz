import { z } from "zod";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { asArray } from "@/lib/messages";

const documentLinkSchema = z.object({
  label: z.string(),
  href: z.enum(["/terms", "/returns", "/privacy", "/lab-tests"]),
});
const contentsLinkSchema = z.object({ label: z.string(), href: z.string() });
const contentBlockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("paragraph"), text: z.string() }),
  z.object({ type: z.literal("list"), items: z.array(z.string()) }),
]);
const sectionSchema = z.object({
  heading: z.string(),
  text: z.string().optional(),
  content: z.array(contentBlockSchema).optional(),
  id: z.string().optional(),
  links: z.array(documentLinkSchema).optional(),
});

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
  const contents = t.has(`${document}.contents`)
    ? asArray(contentsLinkSchema, t.raw(`${document}.contents`))
    : sections.map((section, index) => ({
        label: section.heading,
        href: `#${section.id ?? `legal-section-${index + 1}`}`,
      }));
  const description = t.has(`${document}.description`) ? t(`${document}.description`) : null;
  const hasContents = contents.length > 0;
  const contentsHeading = t.has(`${document}.contentsHeading`)
    ? t(`${document}.contentsHeading`)
    : t("contentsLabel");

  return (
    <div className="min-h-screen bg-base">
      <section className={`mx-auto ${hasContents ? "max-w-7xl" : "max-w-3xl"} px-6 py-20`}>
        <header className={`mb-12 ${hasContents ? "mx-auto max-w-3xl" : ""}`}>
          <h1
            className={`reveal ${description ? "mb-3" : "mb-10"} text-3xl font-semibold text-ink sm:text-4xl`}
            style={{ animationDelay: "0s" }}
          >
            {t(`${document}.title`)}
          </h1>
          {description && <p className="leading-relaxed text-muted">{description}</p>}
        </header>
        <div className={hasContents ? "grid grid-cols-1 items-start gap-8 lg:grid-cols-[19rem_minmax(0,1fr)] lg:gap-12" : ""}>
        {contents.length > 0 && (
          <nav
            aria-label={contentsHeading}
            className="rounded-3xl border border-line bg-paper p-5 shadow-sm sm:p-7 lg:sticky lg:top-28 lg:max-h-[calc(100vh-8rem)] lg:overflow-y-auto"
          >
            <h2 className="mb-4 text-lg font-semibold text-ink">{contentsHeading}</h2>
            <ol className="space-y-1.5">
              {contents.map((item) => (
                <li key={item.href}>
                  <a
                    className="block rounded-xl px-3 py-2.5 text-muted transition-colors hover:bg-surface hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    href={item.href}
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        )}
        <div className="reveal space-y-8" style={{ animationDelay: "0.1s" }}>
          {sections.map((section, index) => (
            <section
              id={section.id ?? `legal-section-${index + 1}`}
              key={section.heading}
              className="scroll-mt-24"
            >
              <h2 className="mb-2 text-lg font-semibold text-ink">{section.heading}</h2>
              {section.content ? (
                <div className="space-y-4">
                  {section.content.map((block, blockIndex) =>
                    block.type === "paragraph" ? (
                      <p key={`${section.heading}-paragraph-${blockIndex}`} className="leading-relaxed text-muted">
                        {block.text}
                      </p>
                    ) : (
                      <ul
                        key={`${section.heading}-list-${blockIndex}`}
                        className="list-disc space-y-2 pl-6 leading-relaxed text-muted"
                      >
                        {block.items.map((item) => <li key={item}>{item}</li>)}
                      </ul>
                    ),
                  )}
                </div>
              ) : (
                section.text && <p className="whitespace-pre-line leading-relaxed text-muted">{section.text}</p>
              )}
              {section.links && (
                <ul className="mt-3 list-disc space-y-2 pl-5 text-muted">
                  {section.links.map((link) => (
                    <li key={link.href}>
                      <Link className="underline-offset-4 hover:text-ink hover:underline" href={link.href}>
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
        </div>
      </section>
    </div>
  );
}
