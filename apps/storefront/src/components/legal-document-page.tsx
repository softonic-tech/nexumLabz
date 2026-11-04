import type { ReactNode } from "react";
import { z } from "zod";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { asArray } from "@/lib/messages";

const documentLinkSchema = z.object({
  label: z.string(),
  href: z.enum(["/terms", "/returns", "/privacy", "/coa"]),
});
const contentsLinkSchema = z.object({ label: z.string(), href: z.string() });
const contentBlockSchema = z.discriminatedUnion("type", [
  // `accent` sets a line in the brand colour — a short tagline between
  // paragraphs (the shipping page's "Envíos a toda Europa").
  z.object({ type: z.literal("paragraph"), text: z.string(), tone: z.literal("accent").optional() }),
  z.object({ type: z.literal("list"), items: z.array(z.string()) }),
  // A small data table (the shipping page's rates). A `kind: "figure"` column
  // holds prices, which the store always sets in `font-figure`. A string, not a
  // boolean: the message catalog is a tree of strings (`i18n/messages.ts`).
  z.object({
    type: z.literal("table"),
    columns: z.array(z.object({ label: z.string(), kind: z.literal("figure").optional() })).min(1),
    rows: z.array(z.array(z.string())).min(1),
  }),
  // A boxed notice inside a section: `note` for a regulatory mention (dashed,
  // italic — the English FDA line), `warning` for a usage warning (red).
  z.object({
    type: z.literal("callout"),
    variant: z.enum(["note", "warning"]),
    title: z.string(),
    text: z.string(),
  }),
]);

/**
 * The minimal inline markup legal copy may carry: `**bold**`, `*italic*` and
 * a line break. Parsed into React elements — never injected as HTML — so a
 * translator cannot put markup on the page by accident.
 */
export function renderInline(text: string): ReactNode[] {
  return text.split("\n").flatMap((line, lineIndex) => {
    const parts = line.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).filter((part) => part !== "");
    const nodes = parts.map((part, partIndex): ReactNode => {
      const key = `${String(lineIndex)}-${String(partIndex)}`;
      if (part.startsWith("**") && part.endsWith("**")) return <strong key={key}>{part.slice(2, -2)}</strong>;
      if (part.startsWith("*") && part.endsWith("*") && part.length > 2) return <em key={key}>{part.slice(1, -1)}</em>;
      return part;
    });
    return lineIndex === 0 ? nodes : [<br key={`br-${String(lineIndex)}`} />, ...nodes];
  });
}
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
                      <p
                        key={`${section.heading}-paragraph-${blockIndex}`}
                        className={`legal-text leading-relaxed ${block.tone === "accent" ? "legal-text--accent" : "text-muted"}`}
                      >
                        {renderInline(block.text)}
                      </p>
                    ) : block.type === "table" ? (
                      <div key={`${section.heading}-table-${blockIndex}`} className="legal-table">
                        <table>
                          <thead>
                            <tr>
                              {block.columns.map((column) => (
                                <th key={column.label} scope="col">{column.label}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {block.rows.map((row) => (
                              <tr key={row.join("|")}>
                                {row.map((cell, cellIndex) => (
                                  <td
                                    key={`${String(cellIndex)}-${cell}`}
                                    data-label={block.columns[cellIndex]?.label}
                                    className={block.columns[cellIndex]?.kind === "figure" ? "legal-table__figure font-figure" : undefined}
                                  >
                                    {renderInline(cell)}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : block.type === "callout" ? (
                      <div
                        key={`${section.heading}-callout-${blockIndex}`}
                        className={`legal-callout legal-callout--${block.variant}`}
                        role="note"
                      >
                        <span className="legal-callout__title">{block.title}</span>
                        <p>{renderInline(block.text)}</p>
                      </div>
                    ) : (
                      <ul
                        key={`${section.heading}-list-${blockIndex}`}
                        className="legal-text list-disc space-y-2 pl-6 leading-relaxed text-muted"
                      >
                        {block.items.map((item) => <li key={item}>{renderInline(item)}</li>)}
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
