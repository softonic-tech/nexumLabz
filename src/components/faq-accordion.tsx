export interface FaqEntry {
  question: string;
  answer: string;
}

export function FaqAccordion({ entries }: { entries: FaqEntry[] }) {
  return (
    <div className="divide-y divide-line rounded-lg border border-line bg-surface">
      {entries.map((entry) => (
        <details key={entry.question} className="group p-5">
          <summary className="flex cursor-pointer list-none items-center justify-between text-white">
            {entry.question}
            <span aria-hidden="true" className="ml-4 text-accent transition group-open:rotate-45">+</span>
          </summary>
          <p className="mt-3 text-sm leading-relaxed text-zinc-400">{entry.answer}</p>
        </details>
      ))}
    </div>
  );
}
