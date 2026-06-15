"use client";

import { useRef } from "react";
import { Link } from "@/i18n/navigation";

interface FaqEntry {
  question: string;
  answer: string;
}

interface HomeFaqProps {
  entries: FaqEntry[];
  eyebrow: string;
  title: string;
  titleEm: string;
  helpText: string;
  ctaLabel: string;
}

export function HomeFaq({
  entries,
  eyebrow,
  title,
  titleEm,
  helpText,
  ctaLabel,
}: HomeFaqProps) {
  const listRef = useRef<HTMLDivElement>(null);

  function toggleItem(itemEl: HTMLElement) {
    const ansEl = itemEl.querySelector<HTMLElement>(".faq__a");
    const btnEl = itemEl.querySelector<HTMLButtonElement>(".faq__q");
    if (!ansEl || !btnEl) return;

    const isOpen = itemEl.classList.contains("open");

    // Close all siblings
    if (listRef.current) {
      listRef.current.querySelectorAll<HTMLElement>(".faq__item.open").forEach((other) => {
        if (other !== itemEl) {
          other.classList.remove("open");
          const otherAns = other.querySelector<HTMLElement>(".faq__a");
          const otherBtn = other.querySelector<HTMLButtonElement>(".faq__q");
          if (otherAns) otherAns.style.maxHeight = "";
          if (otherBtn) otherBtn.setAttribute("aria-expanded", "false");
        }
      });
    }

    if (isOpen) {
      itemEl.classList.remove("open");
      ansEl.style.maxHeight = "";
      btnEl.setAttribute("aria-expanded", "false");
    } else {
      itemEl.classList.add("open");
      ansEl.style.maxHeight = ansEl.scrollHeight + "px";
      btnEl.setAttribute("aria-expanded", "true");
    }
  }

  return (
    <div className="faq__grid">
      <div className="faq__aside reveal">
        <span className="eyebrow">{eyebrow}</span>
        <h2 className="h2">
          {title} <span className="em">{titleEm}</span>
        </h2>
        <p>{helpText}</p>
        <Link href="/contact" className="btn btn--ghost btn--sm">
          {ctaLabel} <span className="arw">→</span>
        </Link>
      </div>

      <div className="faq__list reveal" ref={listRef}>
        {entries.map((entry) => (
          <div key={entry.question} className="faq__item">
            <button
              className="faq__q"
              aria-expanded="false"
              onClick={(e) => {
                const item = (e.currentTarget as HTMLElement).closest<HTMLElement>(".faq__item");
                if (item) toggleItem(item);
              }}
            >
              {entry.question}
              <span className="faq__icon" aria-hidden="true" />
            </button>
            <div className="faq__a">
              <p>{entry.answer}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
