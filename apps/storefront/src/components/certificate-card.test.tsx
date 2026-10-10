import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import esMessages from "../../messages/es.json";
import type { CertificateView } from "@/lib/catalog/certificates";

// The preview fetches and draws a PDF; that is the thumbnail's business, not
// this card's, so it is replaced at its module boundary.
vi.mock("@/components/coa-thumbnail", () => ({ CoaThumbnail: () => null }));

import { CertificateCard } from "./certificate-card";

const FULL: CertificateView = {
  slug: "bpc-157",
  productName: "BPC-157",
  sample: "BPC-157 10 mg",
  lotCode: "BPC10-001",
  purityPercent: 99.74,
  laboratory: "Janoshik",
  verificationKey: "JW6VRH2XBBNI",
};

function renderCard(certificate: CertificateView) {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <CertificateCard certificate={certificate} locale="es" />
    </NextIntlClientProvider>,
  );
}

function fact(label: string): string | null {
  const term = screen.queryByText(label, { selector: "dt" });
  return term?.parentElement === null || term === null
    ? null
    : within(term.parentElement).getByRole("definition").textContent;
}

describe("<CertificateCard />", () => {
  it("shows every detail the certificate carries", () => {
    renderCard(FULL);

    expect(screen.getByRole("heading", { name: "BPC-157 10 mg" })).toBeInTheDocument();
    expect(screen.getByText("Producto en cuestión: BPC-157")).toBeInTheDocument();
    expect(fact("Muestra")).toBe("BPC-157 10 mg");
    expect(fact("Lote")).toBe("BPC10-001");
    expect(fact("Pureza medida")).toMatch(/^99,74\s%$/);
    expect(fact("Laboratorio")).toBe("Janoshik");
    expect(fact("Clave de verificación")).toBe("JW6VRH2XBBNI");
  });

  it("renders no row for a detail that was never entered", () => {
    renderCard({ ...FULL, lotCode: null, purityPercent: null, verificationKey: null });

    expect(fact("Lote")).toBeNull();
    expect(fact("Pureza medida")).toBeNull();
    expect(fact("Clave de verificación")).toBeNull();
    expect(fact("Laboratorio")).toBe("Janoshik");
  });

  it("opens the in-page viewer from the document itself and downloads from an icon", () => {
    renderCard(FULL);

    const preview = screen.getByRole("link", { name: "Ampliar el documento" });
    expect(preview).toHaveAttribute("href", "https://api.test/v1/products/bpc-157/coa");
    expect(preview).toHaveAttribute("aria-haspopup", "dialog");
    expect(preview).toHaveClass("coa-card__preview");

    expect(screen.getByRole("link", { name: "Descargar el documento" })).toHaveAttribute(
      "href",
      "https://api.test/v1/products/bpc-157/coa/file?download=1",
    );
    // One link per action: no separate "enlarge" button beside the preview.
    expect(screen.getAllByRole("link")).toHaveLength(2);
  });
});
