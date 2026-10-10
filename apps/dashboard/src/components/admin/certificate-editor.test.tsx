import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { adminCertificateSchema, type AdminCertificate } from "@nexum/contracts";

import type { ActionResult } from "@/lib/admin/actions";
import esMessages from "../../../messages/es.json";

const createCertificateAction = vi.fn<(input: unknown) => Promise<ActionResult<{ id: string }>>>();
const updateCertificateAction =
  vi.fn<(id: string, input: unknown) => Promise<ActionResult<{ id: string }>>>();
const deleteCertificateAction = vi.fn<(id: string) => Promise<ActionResult<null>>>();

const push = vi.fn<(href: string) => void>();
const refresh = vi.fn<() => void>();

vi.mock("@/lib/admin/actions", () => ({
  createCertificateAction: (input: unknown) => createCertificateAction(input),
  updateCertificateAction: (id: string, input: unknown) => updateCertificateAction(id, input),
  deleteCertificateAction: (id: string) => deleteCertificateAction(id),
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push, refresh }),
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

const { CertificateEditor } = await import("./certificate-editor");

const CERTIFICATE_ID = "99999999-9999-4999-8999-999999999999";
const ISO = "2026-10-10T10:00:00.000Z";

function buildCertificate(): AdminCertificate {
  return adminCertificateSchema.parse({
    id: CERTIFICATE_ID,
    productId: null,
    sample: "BPC-157 10 mg",
    lotCode: null,
    purityPercent: null,
    laboratory: null,
    verificationKey: null,
    verificationUrl: null,
    published: false,
    sortOrder: 0,
    fileType: null,
    fileUrl: null,
    createdAt: ISO,
    updatedAt: ISO,
  });
}

function renderEditor(certificate?: AdminCertificate) {
  render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <CertificateEditor {...(certificate === undefined ? {} : { certificate })} products={[]} />
    </NextIntlClientProvider>,
  );
}

const forbidden = {
  ok: false as const,
  code: "FORBIDDEN" as const,
  reason: null,
  message: "Forbidden resource",
};

describe("CertificateEditor", () => {
  beforeEach(() => {
    createCertificateAction.mockReset();
    updateCertificateAction.mockReset();
    deleteCertificateAction.mockReset();
    push.mockReset();
    refresh.mockReset();
  });

  it("creates and lands on the edit page, where the upload lives", async () => {
    const user = userEvent.setup();
    createCertificateAction.mockResolvedValue({ ok: true, data: { id: CERTIFICATE_ID } });
    renderEditor();

    await user.type(screen.getByRole("textbox", { name: /muestra/i }), "BPC-157 10 mg");
    await user.click(screen.getByRole("button", { name: "Crear certificado" }));

    expect(createCertificateAction).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(`/admin/certificates/${CERTIFICATE_ID}`);
  });

  it("renders a failed save as translated copy, never the server's English", async () => {
    const user = userEvent.setup();
    updateCertificateAction.mockResolvedValue(forbidden);
    renderEditor(buildCertificate());

    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(
      screen.getByText(esMessages.admin.certificates.errors.FORBIDDEN),
    ).toBeInTheDocument();
    expect(screen.queryByText("Forbidden resource")).not.toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("refreshes after a successful save", async () => {
    const user = userEvent.setup();
    updateCertificateAction.mockResolvedValue({ ok: true, data: { id: CERTIFICATE_ID } });
    renderEditor(buildCertificate());

    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(updateCertificateAction).toHaveBeenCalledWith(
      CERTIFICATE_ID,
      expect.objectContaining({ sample: "BPC-157 10 mg" }),
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("offers delete only when editing, and returns to the list after it", async () => {
    const user = userEvent.setup();
    deleteCertificateAction.mockResolvedValue({ ok: true, data: null });
    renderEditor(buildCertificate());

    await user.click(screen.getByRole("button", { name: "Eliminar" }));
    await user.click(screen.getByRole("button", { name: "Eliminar certificado" }));

    expect(deleteCertificateAction).toHaveBeenCalledWith(CERTIFICATE_ID);
    expect(push).toHaveBeenCalledWith("/admin/certificates");
  });

  it("has no delete control on the create form", () => {
    renderEditor();

    expect(screen.queryByRole("button", { name: "Eliminar" })).not.toBeInTheDocument();
  });
});
