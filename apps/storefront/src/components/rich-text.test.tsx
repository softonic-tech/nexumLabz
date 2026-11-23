import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RichText } from "@/components/rich-text";

/**
 * The description is the ONE place on the storefront where markup an operator
 * typed reaches `dangerouslySetInnerHTML`.
 *
 * Two things therefore have to be true at once, and this suite pins both: rich
 * copy renders as structure a reader can use, and everything that executes,
 * loads or navigates is gone. The sanitiser's own policy is covered by
 * `libs/rich-text`; what is verified here is that this component actually calls
 * it — a render path that forgot to would pass every test in that library.
 */

describe("RichText", () => {
  it("relie chaque entrée du sommaire au bon titre, y compris si deux titres se ressemblent", () => {
    render(<RichText contentsLabel="Sommaire" description="<h2>Un</h2><h2>Deux</h2><h2>Un</h2>" />);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(3);
    for (const [i, link] of links.entries()) {
      expect(link).toHaveAttribute("href", `#article-section-${i + 1}`);
      expect(document.getElementById(`article-section-${i + 1}`)).toHaveTextContent(link.textContent ?? "");
    }
  });

  it("renders authored markup as real elements", () => {
    render(
      <RichText description="<h3>Dosificación</h3><p>Disuelve <strong>5 g</strong> en agua.</p><ul><li>Mañana</li><li>Entreno</li></ul>" />,
    );

    expect(screen.getByRole("heading", { name: "Dosificación", level: 3 })).toBeInTheDocument();
    expect(screen.getByText("5 g").tagName).toBe("STRONG");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("renders a table, because an amino-acid profile is one", () => {
    render(
      <RichText description="<table><thead><tr><th>Aminoácido</th><th>mg</th></tr></thead><tbody><tr><td>Leucina</td><td>2500</td></tr></tbody></table>" />,
    );

    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Aminoácido" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Leucina" })).toBeInTheDocument();
  });

  it("strips a script tag AND its contents", () => {
    const { container } = render(
      <RichText description={'<p>Seguro</p><script>window.pwned = 1;</script>'} />,
    );

    expect(screen.getByText("Seguro")).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();
    // The CONTENTS matter as much as the tag: a sanitiser that dropped only the
    // element would leave `window.pwned = 1;` as visible body copy.
    expect(container.textContent).not.toContain("window.pwned");
  });

  it("strips a javascript: href while keeping the text around it", () => {
    const { container } = render(
      <RichText description={'<p><a href="javascript:alert(1)">Pulsa aquí</a></p>'} />,
    );

    expect(screen.getByText("Pulsa aquí")).toBeInTheDocument();
    // No href at all: an anchor without one is not a link and cannot navigate.
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(container.querySelector("a")?.hasAttribute("href")).toBe(false);
  });

  it("strips an inline event handler", () => {
    const { container } = render(
      <RichText description={'<p onclick="steal()">Texto</p>'} />,
    );

    expect(container.querySelector("p")?.hasAttribute("onclick")).toBe(false);
  });

  it("keeps an http link and forces a safe rel on a new window", () => {
    render(
      <RichText
        description={'<p><a href="https://certs.test/coa.pdf" target="_blank">Certificado</a></p>'}
      />,
    );

    const link = screen.getByRole("link", { name: "Certificado" });
    expect(link).toHaveAttribute("href", "https://certs.test/coa.pdf");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("keeps the closed accent-divider preset — the one sanctioned way to color a separator", () => {
    const { container } = render(
      <RichText description={'<p>Antes</p><hr class="divider--accent"><p>Después</p>'} />,
    );

    expect(container.querySelector("hr.divider--accent")).not.toBeNull();
  });

  it("renders a description with no markup as text, preserving its line breaks", () => {
    // Every description written before the editor existed is this shape, and its
    // newlines are its only structure. It must never reach innerHTML.
    const plain = "Primera línea\nSegunda línea";
    const { container } = render(<RichText description={plain} />);

    expect(container.textContent).toBe(plain);
    expect(screen.getByText(/Primera línea/)).toHaveClass("whitespace-pre-line");
  });

  it("renders nothing when the description sanitises away entirely", () => {
    const { container } = render(<RichText description="<script>evil()</script>" />);

    expect(container).toBeEmptyDOMElement();
  });
});
