import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";

import esMessages from "../../messages/es.json";
import type { CertificateView } from "@/lib/catalog/certificates";

import { CertificateCard } from "./certificate-card";

const ID = "11111111-1111-4111-8111-111111111111";
const FILE = `https://api.test/v1/certificates/${ID}/file`;

const FULL: CertificateView = {
  id: ID,
  sample: "BPC-157 10 mg",
  productName: "BPC-157",
  lotCode: "BPC10-001",
  purityPercent: 99.74,
  laboratory: "Janoshik",
  verificationKey: "JW6VRH2XBBNI",
  verificationUrl: "https://janoshik.com/verify/?key=JW6VRH2XBBNI",
  verificationSite: "janoshik.com",
  fileType: "application/pdf",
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
  return term === null || term.parentElement === null
    ? null
    : within(term.parentElement).getByRole("definition").textContent;
}

describe("<CertificateCard />", () => {
  it("shows every detail the certificate carries", () => {
    renderCard(FULL);

    expect(screen.getByRole("heading", { name: "BPC-157 10 mg" })).toBeInTheDocument();
    expect(screen.getByText("Producto en cuestión: BPC-157")).toBeInTheDocument();
    // The sample is the title; repeating it as a fact was noise.
    expect(fact("Muestra")).toBeNull();
    expect(fact("Lote")).toBe("BPC10-001");
    expect(screen.getByText("Pureza medida").nextElementSibling?.textContent).toMatch(/^99,74\s%$/);
    expect(fact("Laboratorio")).toBe("Janoshik");
    expect(fact("Clave de verificación")).toBe("JW6VRH2XBBNI");
  });

  it("renders no row for a missing detail, and no product line when unlinked", () => {
    renderCard({ ...FULL, productName: null, lotCode: null, purityPercent: null, verificationKey: null });

    expect(fact("Lote")).toBeNull();
    expect(screen.queryByText("Pureza medida")).not.toBeInTheDocument();
    expect(fact("Clave de verificación")).toBeNull();
    expect(screen.queryByText(/Producto en cuestión/)).not.toBeInTheDocument();
  });

  it("offers enlarge, download and the laboratory's verification page", () => {
    renderCard(FULL);

    const enlarge = screen.getByRole("link", { name: "Ampliar el documento" });
    expect(enlarge).toHaveAttribute("href", FILE);
    expect(enlarge).toHaveAttribute("aria-haspopup", "dialog");
    expect(screen.getByRole("link", { name: "Descargue el documento" })).toHaveAttribute(
      "href",
      `${FILE}?download=1`,
    );
    const verify = screen.getByRole("link", { name: "Consulta en janoshik.com" });
    expect(verify).toHaveAttribute("href", "https://janoshik.com/verify/?key=JW6VRH2XBBNI");
    expect(verify).toHaveAttribute("target", "_blank");
    expect(verify).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("lets the preview open the viewer too, without a second link for screen readers", () => {
    const { container } = renderCard(FULL);

    const preview = container.querySelector(".coa-card__preview");
    expect(preview).toHaveAttribute("aria-hidden", "true");
    expect(preview).toHaveAttribute("tabindex", "-1");
    expect(screen.getAllByRole("link", { name: "Ampliar el documento" })).toHaveLength(1);
  });

  it("previews with the API's ready-made image, never by running PDF.js on the page", () => {
    const { container } = renderCard(FULL);

    const image = container.querySelector(".coa-preview img");
    expect(image).toHaveAttribute("src", `https://api.test/v1/certificates/${ID}/preview`);
    expect(image).toHaveAttribute("loading", "lazy");
  });

  it("keeps the verification key and the laboratory's page together", () => {
    const { container } = renderCard(FULL);

    const panel = container.querySelector(".coa-card__verify");
    expect(panel).not.toBeNull();
    const scoped = within(panel as HTMLElement);
    expect(scoped.getByText("JW6VRH2XBBNI")).toHaveClass("coa-card__code");
    expect(scoped.getByRole("link", { name: "Consulta en janoshik.com" })).toBeInTheDocument();
    // Not a third button any more.
    expect(container.querySelector(".coa-card__actions")?.querySelectorAll("a")).toHaveLength(2);
  });

  it("shows the verify link alone when there is no key, and no panel when there is neither", () => {
    const { unmount } = renderCard({ ...FULL, verificationKey: null });
    expect(screen.getByRole("link", { name: "Consulta en janoshik.com" })).toBeInTheDocument();
    expect(fact("Clave de verificación")).toBeNull();
    unmount();

    const bare = renderCard({ ...FULL, verificationKey: null, verificationUrl: null, verificationSite: null });
    expect(bare.container.querySelector(".coa-card__verify")).toBeNull();
  });

  it("omits the verify link when the certificate has none", () => {
    renderCard({ ...FULL, verificationUrl: null, verificationSite: null });

    expect(screen.queryByRole("link", { name: /Consulta en/ })).not.toBeInTheDocument();
  });
});
