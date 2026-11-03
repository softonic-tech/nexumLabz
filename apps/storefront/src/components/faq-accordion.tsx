import { z } from "zod";

/**
 * One question and answer, as the `faq.items`, `home.faqItems` and
 * `product.faqItems` message arrays hold them — parsed through this one schema
 * wherever they are read.
 */
export const faqEntrySchema = z.object({ question: z.string(), answer: z.string() });
export type FaqEntry = z.infer<typeof faqEntrySchema>;

export function FaqAccordion({ entries }: { entries: FaqEntry[] }) {
  return (
    <div className="divide-y divide-line rounded-lg border border-line bg-paper">
      {entries.map((entry) => (
        <details key={entry.question} className="group p-5">
          <summary className="flex cursor-pointer list-none items-center justify-between text-ink">
            {entry.question}
            <span aria-hidden="true" className="ml-4 text-accent transition group-open:rotate-45">+</span>
          </summary>
          <p className="mt-3 text-sm leading-relaxed text-muted">{entry.answer}</p>
        </details>
      ))}
    </div>
  );
}
