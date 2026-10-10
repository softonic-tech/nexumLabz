import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { buildProduct } from "@/test/catalog-fixtures";

const { fetchAllProducts } = vi.hoisted(() => ({ fetchAllProducts: vi.fn() }));

vi.mock("@/lib/api", () => ({ fetchAllProducts }));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/components/certificate-card", () => ({
  CertificateCard: ({ certificate }: { certificate: { slug: string } }) => (
    <div data-testid="certificate-card" data-slug={certificate.slug} />
  ),
}));

const { default: CoaPage } = await import("./page");

function params(locale: string) {
  return { params: Promise.resolve({ locale }) };
}

beforeEach(() => {
  fetchAllProducts.mockReset();
});

describe("CoaPage", () => {
  it("lists every product whose certificate the shop offers, in catalogue order", async () => {
    fetchAllProducts.mockResolvedValue([
      buildProduct({ slug: "bpc-157", hasCoa: true }),
      buildProduct({ slug: "hidden", hasCoa: false }),
      buildProduct({ slug: "tb-500", hasCoa: true }),
    ]);

    render(await CoaPage(params("fr")));

    expect(fetchAllProducts).toHaveBeenCalledWith({ sort: "manual", locale: "fr" });
    expect(screen.getByRole("heading", { level: 1, name: "title" })).toBeInTheDocument();
    expect(
      screen.getAllByTestId("certificate-card").map((card) => card.dataset["slug"]),
    ).toEqual(["bpc-157", "tb-500"]);
  });

  it("says so, rather than rendering an empty grid, when none is published", async () => {
    fetchAllProducts.mockResolvedValue([buildProduct({ hasCoa: false })]);

    render(await CoaPage(params("es")));

    expect(screen.queryAllByTestId("certificate-card")).toHaveLength(0);
    expect(screen.getByText("empty")).toBeInTheDocument();
  });
});
