import type { ComponentProps } from "react";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminCertificateSchema, type AdminCertificate } from "@nexum/contracts";

import { AdminApiError } from "@/lib/admin/http";

import esMessages from "../../../../../../messages/es.json";

/**
 * The certificate list. `admin/affiliates/page.test.tsx`'s shape; the publish
 * switch and delete button are client components with their own mocks.
 */

const listCertificates = vi.fn<(http: unknown) => Promise<unknown>>();
const loadCertificateProductOptions = vi.fn<(http: unknown, locale: string) => Promise<unknown>>();

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace?: string) => {
    const { createTranslator } = await import("next-intl");
    const messages: Record<string, unknown> = esMessages;
    return namespace === undefined
      ? createTranslator({ locale: "es", messages })
      : createTranslator({ locale: "es", messages, namespace });
  },
}));

vi.mock("@/lib/api/client", () => ({ createServerApiClient: async () => ({}) }));
vi.mock("@/lib/admin/http-adapter", () => ({ createAdminHttp: () => ({}) }));
vi.mock("@/lib/admin/api", () => ({
  listCertificates: (http: unknown) => listCertificates(http),
}));
vi.mock("@/lib/admin/certificate-products", () => ({
  loadCertificateProductOptions: (http: unknown, locale: string) =>
    loadCertificateProductOptions(http, locale),
}));
vi.mock("@/lib/admin/actions", () => ({
  setCertificatePublishedAction: vi.fn(),
  deleteCertificateAction: vi.fn(),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: (props: ComponentProps<"a">) => <a {...props} />,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const { default: AdminCertificatesPage } = await import("./page");

const ISO = "2026-10-10T10:00:00.000Z";
const PRODUCT_ID = "22222222-2222-4222-8222-222222222222";

function certificate(overrides: Partial<AdminCertificate> = {}): AdminCertificate {
  return adminCertificateSchema.parse({
    id: "99999999-9999-4999-8999-999999999999",
    productId: PRODUCT_ID,
    sample: "BPC-157 10 mg",
    lotCode: "L-1",
    purityPercent: 99.74,
    laboratory: "Janoshik",
    verificationKey: null,
    verificationUrl: null,
    published: true,
    sortOrder: 0,
    fileType: "application/pdf",
    fileUrl: "https://storage.test/signed.pdf",
    createdAt: ISO,
    updatedAt: ISO,
    ...overrides,
  });
}

async function renderPage() {
  const ui = await AdminCertificatesPage({ params: Promise.resolve({ locale: "es" }) });
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("AdminCertificatesPage", () => {
  beforeEach(() => {
    listCertificates.mockReset();
    loadCertificateProductOptions.mockReset();
    loadCertificateProductOptions.mockResolvedValue([{ id: PRODUCT_ID, name: "BPC-157" }]);
  });

  it("lists each certificate with its product, purity and a link to edit it", async () => {
    listCertificates.mockResolvedValue([certificate()]);

    await renderPage();

    const table = within(screen.getByRole("table"));
    expect(table.getByRole("link", { name: "Ver el certificado BPC-157 10 mg" })).toHaveAttribute(
      "href",
      "/admin/certificates/99999999-9999-4999-8999-999999999999",
    );
    expect(table.getByText("BPC-157")).toBeInTheDocument();
    expect(table.getByText("99,74 %")).toBeInTheDocument();
    expect(table.getByText("PDF")).toBeInTheDocument();
    expect(table.getByRole("switch", { name: "Publicar BPC-157 10 mg" })).toBeChecked();
  });

  it("flags a certificate with no document, and shows dashes for empty fields", async () => {
    listCertificates.mockResolvedValue([
      certificate({ productId: null, lotCode: null, purityPercent: null, fileType: null, fileUrl: null }),
    ]);

    await renderPage();

    const table = within(screen.getByRole("table"));
    expect(table.getByText("Sin documento")).toBeInTheDocument();
    expect(table.getAllByText("—").length).toBeGreaterThanOrEqual(3);
  });

  it("still renders when the product list fails", async () => {
    listCertificates.mockResolvedValue([certificate()]);
    loadCertificateProductOptions.mockResolvedValue(undefined);

    await renderPage();

    expect(screen.getByText("Producto no disponible")).toBeInTheDocument();
  });

  it("shows the empty state when there are none", async () => {
    listCertificates.mockResolvedValue([]);

    await renderPage();

    expect(screen.getByText("Todavía no hay certificados")).toBeInTheDocument();
  });

  it("renders the error state when the list cannot be loaded", async () => {
    listCertificates.mockRejectedValue(
      new AdminApiError({ status: 500, code: "INTERNAL_ERROR", message: "boom", requestId: "req-1" }),
    );

    await renderPage();

    expect(screen.getByText("No hemos podido cargar los certificados")).toBeInTheDocument();
  });
});
