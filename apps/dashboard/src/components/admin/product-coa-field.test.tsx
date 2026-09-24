import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";

import { ProductCoaField, type ProductCoaUploads } from "./product-coa-field";
import esMessages from "../../../messages/es.json";

/**
 * The PRODUCT's certificate of analysis control: one PDF per product, with
 * upload, replace, view (a signed URL the API minted on this admin read) and
 * remove. Whether the shop SHOWS it is the form's own `showCoa` checkbox,
 * saved with the product — not this control's business.
 *
 * `uploadCoaPdf` (presign → PUT → attach) has its own suite; this one pins what
 * reaches the three actions and what the operator sees.
 */

const refresh = vi.fn();

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh, push: vi.fn() }),
}));

const PRODUCT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SIGNED = "https://s3.test/nexum-coa/coa/products/p/k.pdf?X-Amz-Signature=abc";
const t = esMessages.admin.productCoa;

function uploads(overrides: Partial<ProductCoaUploads> = {}): ProductCoaUploads {
  return {
    productId: PRODUCT_ID,
    onRequestUpload: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        uploadUrl: "https://storage.test/signed",
        objectKey: `coa/products/${PRODUCT_ID}/k.pdf`,
        expiresInSeconds: 600,
      },
    }),
    onAttach: vi.fn().mockResolvedValue({ ok: true, data: { id: PRODUCT_ID } }),
    onRemove: vi.fn().mockResolvedValue({ ok: true, data: { id: PRODUCT_ID } }),
    ...overrides,
  };
}

function pdf(bytes = 64, type = "application/pdf") {
  return new File([new Uint8Array(bytes)], "coa.pdf", { type });
}

function wrap(children: React.ReactNode) {
  render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      {children}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  refresh.mockReset();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 200 })));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("<ProductCoaField /> — no certificate yet", () => {
  it("says so, offers an upload, and offers nothing to view or remove", () => {
    wrap(<ProductCoaField uploads={uploads()} coaUrl={null} />);

    expect(screen.getByText(t.none)).toBeInTheDocument();
    expect(screen.getByLabelText(t.uploadLabel)).toHaveAttribute("accept", "application/pdf");
    expect(screen.queryByRole("link", { name: t.viewCurrent })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.remove })).not.toBeInTheDocument();
  });

  it("uploads a PDF against THIS product: presign, PUT, attach, then refresh", async () => {
    const user = userEvent.setup();
    const u = uploads();
    wrap(<ProductCoaField uploads={u} coaUrl={null} />);

    await user.upload(screen.getByLabelText(t.uploadLabel), pdf(2048));

    await waitFor(() => expect(screen.getByText(t.uploadSuccess)).toBeInTheDocument());
    expect(u.onRequestUpload).toHaveBeenCalledWith(PRODUCT_ID, { sizeBytes: 2048 });
    expect(u.onAttach).toHaveBeenCalledWith(PRODUCT_ID, {
      objectKey: `coa/products/${PRODUCT_ID}/k.pdf`,
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("refuses a file over 10 MB before asking for a URL", async () => {
    const user = userEvent.setup();
    const u = uploads();
    wrap(<ProductCoaField uploads={u} coaUrl={null} />);

    await user.upload(screen.getByLabelText(t.uploadLabel), pdf(11 * 1024 * 1024));

    expect(await screen.findByText(t.uploadError.tooLarge)).toBeInTheDocument();
    expect(u.onRequestUpload).not.toHaveBeenCalled();
  });

  it("names a failed attach distinctly", async () => {
    const user = userEvent.setup();
    const u = uploads({
      onAttach: vi.fn().mockResolvedValue({ ok: false, code: "VALIDATION_FAILED", reason: null, message: "x" }),
    });
    wrap(<ProductCoaField uploads={u} coaUrl={null} />);

    await user.upload(screen.getByLabelText(t.uploadLabel), pdf());

    expect(await screen.findByText(t.uploadError.attachFailed)).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("<ProductCoaField /> — a certificate on file", () => {
  it("links to the current file through the freshly signed URL, in a new tab", () => {
    wrap(<ProductCoaField uploads={uploads()} coaUrl={SIGNED} />);

    const link = screen.getByRole("link", { name: t.viewCurrent });
    expect(link).toHaveAttribute("href", SIGNED);
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.getByLabelText(t.replaceLabel)).toBeInTheDocument();
  });

  it("replaces the file through the same upload flow", async () => {
    const user = userEvent.setup();
    const u = uploads();
    wrap(<ProductCoaField uploads={u} coaUrl={SIGNED} />);

    await user.upload(screen.getByLabelText(t.replaceLabel), pdf());

    await waitFor(() => expect(u.onAttach).toHaveBeenCalledTimes(1));
  });

  it("removes it, then refreshes the page's data", async () => {
    const user = userEvent.setup();
    const u = uploads();
    wrap(<ProductCoaField uploads={u} coaUrl={SIGNED} />);

    await user.click(screen.getByRole("button", { name: t.remove }));

    await waitFor(() => expect(u.onRemove).toHaveBeenCalledWith(PRODUCT_ID));
    expect(refresh).toHaveBeenCalled();
  });

  it("says so when the remove fails, and does not refresh", async () => {
    const user = userEvent.setup();
    const u = uploads({
      onRemove: vi.fn().mockResolvedValue({ ok: false, code: "NOT_FOUND", reason: null, message: "x" }),
    });
    wrap(<ProductCoaField uploads={u} coaUrl={SIGNED} />);

    await user.click(screen.getByRole("button", { name: t.remove }));

    expect(await screen.findByText(t.removeFailed)).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });
});
