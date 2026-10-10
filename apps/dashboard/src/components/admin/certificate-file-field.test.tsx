import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { CertificateFileType } from "@nexum/contracts";

import type { ActionResult } from "@/lib/admin/actions";
import esMessages from "../../../messages/es.json";

const createCertificateUploadUrlAction = vi.fn<
  (id: string, input: unknown) => Promise<ActionResult<{ uploadUrl: string; objectKey: string }>>
>();
const attachCertificateFileAction =
  vi.fn<(id: string, input: unknown) => Promise<ActionResult<{ id: string }>>>();
const refresh = vi.fn<() => void>();

vi.mock("@/lib/admin/actions", () => ({
  createCertificateUploadUrlAction: (id: string, input: unknown) =>
    createCertificateUploadUrlAction(id, input),
  attachCertificateFileAction: (id: string, input: unknown) => attachCertificateFileAction(id, input),
}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh }),
}));

const { CertificateFileField } = await import("./certificate-file-field");

const CERTIFICATE_ID = "99999999-9999-4999-8999-999999999999";
const copy = esMessages.admin.certificates.file;

function renderField(props: {
  certificateId?: string | undefined;
  fileUrl?: string | null;
  fileType?: CertificateFileType | null;
}) {
  render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <CertificateFileField
        certificateId={"certificateId" in props ? props.certificateId : CERTIFICATE_ID}
        fileUrl={props.fileUrl ?? null}
        fileType={props.fileType ?? null}
      />
    </NextIntlClientProvider>,
  );
}

describe("CertificateFileField", () => {
  beforeEach(() => {
    createCertificateUploadUrlAction.mockReset();
    attachCertificateFileAction.mockReset();
    refresh.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("says to create the certificate first when it has no id yet", () => {
    renderField({ certificateId: undefined });

    expect(screen.getByText(copy.afterSave)).toBeInTheDocument();
    expect(screen.getByLabelText(copy.inputLabel)).toBeDisabled();
  });

  it("previews an image with an <img>", () => {
    renderField({ fileUrl: "https://storage.test/signed.png", fileType: "image/png" });

    expect(screen.getByRole("img", { name: copy.previewAlt })).toHaveAttribute(
      "src",
      "https://storage.test/signed.png",
    );
    expect(screen.getByRole("link", { name: copy.open })).toHaveAttribute(
      "href",
      "https://storage.test/signed.png",
    );
  });

  it("offers a PDF as an open link, without an image preview", () => {
    renderField({ fileUrl: "https://storage.test/signed.pdf", fileType: "application/pdf" });

    expect(screen.queryByRole("img", { name: copy.previewAlt })).not.toBeInTheDocument();
    expect(screen.getByText(copy.pdfName)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: copy.open })).toHaveAttribute(
      "href",
      "https://storage.test/signed.pdf",
    );
  });

  it("accepts PDF and images in the picker", () => {
    renderField({});

    expect(screen.getByLabelText(copy.inputLabel)).toHaveAttribute(
      "accept",
      "application/pdf,image/png,image/jpeg,image/webp",
    );
  });

  it("presigns, PUTs and attaches with the file's type, then refreshes", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 200 })));
    createCertificateUploadUrlAction.mockResolvedValue({
      ok: true,
      data: { uploadUrl: "https://storage.test/put", objectKey: "certificates/k.webp" },
    });
    attachCertificateFileAction.mockResolvedValue({ ok: true, data: { id: CERTIFICATE_ID } });
    renderField({});

    const file = new File([new Uint8Array(64)], "report.webp", { type: "image/webp" });
    await user.upload(screen.getByLabelText(copy.inputLabel), file);

    await waitFor(() => {
      expect(screen.getByText(copy.uploadSuccess)).toBeInTheDocument();
    });
    expect(createCertificateUploadUrlAction).toHaveBeenCalledWith(CERTIFICATE_ID, {
      contentType: "image/webp",
      sizeBytes: 64,
    });
    expect(attachCertificateFileAction).toHaveBeenCalledWith(CERTIFICATE_ID, {
      objectKey: "certificates/k.webp",
      contentType: "image/webp",
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("explains a refused file type without requesting an upload", async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderField({});

    const file = new File([new Uint8Array(64)], "report.gif", { type: "image/gif" });
    await user.upload(screen.getByLabelText(copy.inputLabel), file);

    await waitFor(() => {
      expect(screen.getByText(copy.uploadError.unsupportedType)).toBeInTheDocument();
    });
    expect(createCertificateUploadUrlAction).not.toHaveBeenCalled();
  });
});
