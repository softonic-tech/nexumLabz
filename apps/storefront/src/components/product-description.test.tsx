import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";

import esMessages from "../../messages/es.json";
import { ProductDescription } from "./product-description";

function renderDescription(description: string) {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <ProductDescription description={description} locale="es" />
    </NextIntlClientProvider>,
  );
}

describe("<ProductDescription />", () => {
  it("renders plain text as text, without a frame", () => {
    const { container } = renderDescription("Línea uno\nLínea dos");

    expect(container.querySelector("iframe")).toBeNull();
    expect(screen.getByText(/Línea uno/)).toBeInTheDocument();
  });

  it("renders full HTML verbatim inside a sandboxed frame with no same-origin access", () => {
    const html = '<style>.hero{background:url(a.gif)}</style><div class="hero"><video src="a.mp4"></video></div><script>window.x=1</script>';
    const { container } = renderDescription(html);

    const frame = container.querySelector("iframe");
    expect(frame).not.toBeNull();
    expect(frame?.getAttribute("sandbox")).toBe("allow-scripts allow-popups allow-popups-to-escape-sandbox");
    expect(frame?.getAttribute("sandbox")).not.toContain("allow-same-origin");
    expect(frame?.getAttribute("srcdoc")).toContain(html);
    expect(frame).toHaveAttribute("title", "Descripción del producto");
  });

  it("keeps a hidden plain-text copy for search engines, without CSS or script text", () => {
    const { container } = renderDescription("<style>p{}</style><h2>BPC-157</h2><p>Pureza 99%</p><script>x()</script>");

    const copy = container.querySelector(".sr-only");
    expect(copy).toHaveTextContent("BPC-157 Pureza 99%");
    expect(copy).toHaveAttribute("aria-hidden", "true");
  });
});
