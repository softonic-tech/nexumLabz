import { render, screen } from "@testing-library/react";
import { publicCertificateSchema } from "@nexum/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchCertificates } = vi.hoisted(() => ({ fetchCertificates: vi.fn() }));

vi.mock("@/lib/api", () => ({ fetchCertificates }));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(async () =>
    (key: string, values?: Record<string, unknown>) => (values === undefined ? key : `${key}:${JSON.stringify(values)}`),
  ),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

vi.mock("@/components/certificate-card", () => ({
  CertificateCard: ({ certificate }: { certificate: { id: string; productName: string | null } }) => (
    <div data-testid="certificate-card" data-id={certificate.id} data-product={certificate.productName} />
  ),
}));

const { default: CoaPage } = await import("./page");

function certificate(id: string) {
  return publicCertificateSchema.parse({
    id,
    sample: "BPC-157 10 mg",
    lotCode: null,
    purityPercent: null,
    laboratory: null,
    verificationKey: null,
    verificationUrl: null,
    fileType: "application/pdf",
    product: { slug: "bpc-157", translations: [{ locale: "es", name: "BPC-157 es" }, { locale: "fr", name: "BPC-157 fr" }] },
  });
}

function params(locale: string) {
  return { params: Promise.resolve({ locale }) };
}

beforeEach(() => {
  fetchCertificates.mockReset();
});

describe("CoaPage", () => {
  it("renders one card per published certificate, in the API's order, for the locale", async () => {
    const a = "11111111-1111-4111-8111-111111111111";
    const b = "22222222-2222-4222-8222-222222222222";
    fetchCertificates.mockResolvedValue([certificate(a), certificate(b)]);

    render(await CoaPage(params("fr")));

    expect(screen.getByRole("heading", { level: 1, name: "title" })).toBeInTheDocument();
    const cards = screen.getAllByTestId("certificate-card");
    expect(cards.map((card) => card.dataset["id"])).toEqual([a, b]);
    expect(cards[0]?.dataset["product"]).toBe("BPC-157 fr");
  });

  it("leads with the laboratory facts, without a lot count", async () => {
    const a = "11111111-1111-4111-8111-111111111111";
    const withLab = { ...certificate(a), laboratory: "Janoshik", verificationUrl: "https://verify.janoshik.com/x" };
    fetchCertificates.mockResolvedValue([withLab, { ...certificate("22222222-2222-4222-8222-222222222222"), laboratory: "Janoshik" }]);

    render(await CoaPage(params("es")));

    const facts = screen.getByRole("list", { name: "factsLabel" });
    expect(facts).toHaveTextContent('factLabs:{"labs":"Janoshik"}');
    expect(facts).toHaveTextContent("factVerifiable");
    expect(facts).not.toHaveTextContent("factLots");
    expect(screen.queryByRole("heading", { level: 3 })).not.toBeInTheDocument();
  });

  it("links each compound to its own page of lots, once", async () => {
    fetchCertificates.mockResolvedValue([
      certificate("11111111-1111-4111-8111-111111111111"),
      certificate("22222222-2222-4222-8222-222222222222"),
    ]);

    render(await CoaPage(params("fr")));

    const compound = screen.getAllByRole("link", { name: "BPC-157 fr" });
    expect(compound.map((link) => link.getAttribute("href"))).toEqual(["/coa/bpc-157"]);
  });

  it("says so, rather than rendering an empty grid, when none is published", async () => {
    fetchCertificates.mockResolvedValue([]);

    render(await CoaPage(params("es")));

    expect(screen.queryAllByTestId("certificate-card")).toHaveLength(0);
    expect(screen.getByText("empty")).toBeInTheDocument();
  });
});
