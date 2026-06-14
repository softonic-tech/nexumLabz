import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FaqAccordion } from "@/components/faq-accordion";

const entries = [
  { question: "Q one?", answer: "A one." },
  { question: "Q two?", answer: "A two." },
];

describe("FaqAccordion", () => {
  it("renders every question and answer", () => {
    render(<FaqAccordion entries={entries} />);
    expect(screen.getByText("Q one?")).toBeInTheDocument();
    expect(screen.getByText("A two.")).toBeInTheDocument();
  });

  it("uses native disclosure elements", () => {
    const { container } = render(<FaqAccordion entries={entries} />);
    expect(container.querySelectorAll("details")).toHaveLength(2);
  });
});
