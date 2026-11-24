import { expect, it, vi } from "vitest";
import { buildProduct, buildVariant, fixtureId } from "@/test/catalog-fixtures";
import { GET } from "./route";

const api = vi.hoisted(() => ({
  fetchAllProducts: vi.fn(),
  fetchCategories: vi.fn(),
  fetchCertificates: vi.fn(),
}));
vi.mock("@/lib/api", () => api);

it("distingue les formats, les ruptures et les certificats propres au produit", async () => {
  api.fetchCategories.mockResolvedValue([]);
  api.fetchAllProducts.mockResolvedValue([
    buildProduct({
      slug: "reta",
      variants: [
        buildVariant({ id: fixtureId(0), name: { en: "10 mg" }, priceGross: 3400 }),
        buildVariant({ id: fixtureId(1), name: { en: "20 mg" }, priceGross: 6000, available: 0, allowBackorder: true }),
        buildVariant({ id: fixtureId(2), name: { en: "40 mg" }, priceGross: 9800, available: 0 }),
        buildVariant({ id: fixtureId(3), sku: "DISCONTINUED", isActive: false }),
      ],
    }),
  ]);
  api.fetchCertificates.mockResolvedValue([
    { product: { slug: "reta" }, lotCode: "NX-23", laboratory: "Lab A" },
    { product: null, lotCode: "UNLINKED" },
  ]);
  const body = await (await GET()).text();
  expect(body).toMatch(/products\/reta\/10-mg\).*34.*in stock/);
  expect(body).toMatch(/products\/reta\/20-mg\).*60.*on backorder/);
  expect(body).toMatch(/products\/reta\/40-mg\).*98.*out of stock/);
  expect(body).toContain("/coa/reta/nx-23)");
  expect(body).toContain("Lab A");
  expect(body).not.toContain("DISCONTINUED");
  expect(body).not.toContain("UNLINKED");

  api.fetchCertificates.mockRejectedValue(new Error("registre indisponible"));
  const partial = await (await GET()).text();
  expect(partial).toContain("/products/reta/10-mg");
  expect(partial).not.toContain("Published analysis:");
});
