import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import esMessages from "../../messages/es.json";

vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  return {
    setRequestLocale: vi.fn(),
    getTranslations: vi.fn(async ({ namespace }: { namespace: string }) =>
      createTranslator({ locale: "es", messages: esMessages, namespace: namespace as "legal" }),
    ),
  };
});

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));

const { LegalDocumentPage, renderInline } = await import("./legal-document-page");

describe("renderInline", () => {
  it("turns **bold**, *italic* and line breaks into elements, never into raw HTML", () => {
    const { container } = render(<p>{renderInline("a **b** *c*\nd <script>x</script>")}</p>);

    expect(container.querySelector("strong")).toHaveTextContent("b");
    expect(container.querySelector("em")).toHaveTextContent("c");
    expect(container.querySelector("br")).not.toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container).toHaveTextContent("<script>x</script>");
  });
});

describe("the disclaimer, formatted like the reference", () => {
  it("boxes the regulatory note and the usage warning, and bolds the key phrases", async () => {
    const { container } = render(await LegalDocumentPage({ locale: "es", document: "disclaimer" }));

    const callouts = screen.getAllByRole("note");
    expect(callouts).toHaveLength(2);
    expect(callouts[0]).toHaveClass("legal-callout--note");
    expect(callouts[0]).toHaveTextContent("Aviso normativo · Estados Unidos");
    expect(callouts[1]).toHaveClass("legal-callout--warning");
    expect(callouts[1]).toHaveTextContent("Not for human or veterinary consumption.");
    expect([...container.querySelectorAll("strong")].map((node) => node.textContent)).toContain(
      "estrictamente destinados al uso experimental en laboratorio",
    );
    expect(screen.getByRole("heading", { name: "2. Productos de investigación" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Análisis de lotes disponibles" })).toHaveAttribute("href", "/coa");
  });
});
