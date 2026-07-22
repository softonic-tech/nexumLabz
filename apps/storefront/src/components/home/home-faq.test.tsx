import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { HomeFaq } from "@/components/home/home-faq";

/**
 * The home page's FAQ accordion.
 *
 * WHAT IS ACTUALLY AT RISK HERE. This component manipulates the DOM directly —
 * `classList`, `style.maxHeight`, `setAttribute("aria-expanded")` — rather than
 * rendering from state, because the open/close animation is driven by a measured
 * `scrollHeight` that React does not know. Imperative DOM work of that kind has
 * no type checking and no render to disagree with, so `aria-expanded` silently
 * lying is entirely possible and entirely invisible: the panel looks open and a
 * screen reader is told it is closed.
 *
 * Every string is a PROP. The component is a client component and cannot reach
 * the server page's translator, so a hardcoded label here would be untranslatable
 * — the same defect `BestSellersCarousel` was fixed for.
 *
 * `@/i18n/navigation` is mocked: its `Link` resolves locale-prefixed hrefs
 * against Next's router, which does not exist under jsdom.
 */

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const ENTRIES = [
  { question: "¿Enviáis a Portugal?", answer: "Sí, en 48 h." },
  { question: "¿Tenéis COA?", answer: "Uno por lote." },
];

function renderFaq() {
  return render(
    <HomeFaq
      entries={ENTRIES}
      eyebrow="Preguntas"
      title="Lo que"
      titleEm="preguntáis"
      helpText="¿No encuentras tu respuesta?"
      ctaLabel="Escríbenos"
    />,
  );
}

describe("HomeFaq", () => {
  it("renders every entry it was given", () => {
    renderFaq();

    expect(screen.getByRole("button", { name: /¿Enviáis a Portugal\?/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /¿Tenéis COA\?/ })).toBeInTheDocument();
  });

  it("takes all of its copy as props, so the home page can translate it", () => {
    renderFaq();

    expect(screen.getByText("Preguntas")).toBeInTheDocument();
    expect(screen.getByText("preguntáis")).toBeInTheDocument();
    expect(screen.getByText("¿No encuentras tu respuesta?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Escríbenos/ })).toHaveAttribute("href", "/contact");
  });

  it("starts with every panel collapsed and says so", () => {
    renderFaq();

    for (const button of screen.getAllByRole("button")) {
      expect(button).toHaveAttribute("aria-expanded", "false");
    }
  });

  it("announces the open panel as expanded, not just styles it open", async () => {
    // The class and the ARIA state are set by two separate statements in an
    // imperative handler. Nothing but a test keeps them in agreement.
    renderFaq();
    const first = screen.getByRole("button", { name: /¿Enviáis a Portugal\?/ });

    await userEvent.click(first);

    expect(first).toHaveAttribute("aria-expanded", "true");
    expect(first.closest(".faq__item")).toHaveClass("open");
  });

  it("closes an open panel when it is clicked again", async () => {
    renderFaq();
    const first = screen.getByRole("button", { name: /¿Enviáis a Portugal\?/ });

    await userEvent.click(first);
    await userEvent.click(first);

    expect(first).toHaveAttribute("aria-expanded", "false");
    expect(first.closest(".faq__item")).not.toHaveClass("open");
  });

  it("closes the sibling when another entry is opened", async () => {
    // An accordion, not a set of independent disclosures: two panels open at once
    // push the page around and leave the previous answer half-visible.
    renderFaq();
    const first = screen.getByRole("button", { name: /¿Enviáis a Portugal\?/ });
    const second = screen.getByRole("button", { name: /¿Tenéis COA\?/ });

    await userEvent.click(first);
    await userEvent.click(second);

    expect(second).toHaveAttribute("aria-expanded", "true");
    expect(first).toHaveAttribute("aria-expanded", "false");
    expect(first.closest(".faq__item")).not.toHaveClass("open");
  });

  it("renders nothing but the aside when there are no entries", () => {
    // `t.raw()` can hand this component an empty list — see `asArray` — and an
    // empty accordion must be an empty accordion, not a crash.
    render(
      <HomeFaq
        entries={[]}
        eyebrow="Preguntas"
        title="Lo que"
        titleEm="preguntáis"
        helpText="Ayuda"
        ctaLabel="Escríbenos"
      />,
    );

    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByRole("link", { name: /Escríbenos/ })).toBeInTheDocument();
  });
});
