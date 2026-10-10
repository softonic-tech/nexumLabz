import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { adminCertificateSchema, type AdminCertificate } from "@nexum/contracts";

import esMessages from "../../../messages/es.json";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

const {
  CertificateForm,
  buildCertificatePayload,
  parsePurityPercent,
  toCertificateFormValues,
} = await import("./certificate-form");
type CertificateFormValues = import("./certificate-form").CertificateFormValues;
type CertificateFormProps = import("./certificate-form").CertificateFormProps;

const ISO = "2026-10-10T10:00:00.000Z";
const CERTIFICATE_ID = "99999999-9999-4999-8999-999999999999";
const PRODUCT_ID = "22222222-2222-4222-8222-222222222222";

/** PARSED through the response schema rather than cast, so drift fails here. */
function buildCertificate(overrides: Record<string, unknown> = {}): AdminCertificate {
  return adminCertificateSchema.parse({
    id: CERTIFICATE_ID,
    productId: PRODUCT_ID,
    sample: "BPC-157 10 mg",
    lotCode: "L-2026-01",
    purityPercent: 99.74,
    laboratory: "Janoshik",
    verificationKey: "ABCD1234",
    verificationUrl: "https://janoshik.com/verify/ABCD1234",
    published: true,
    sortOrder: 3,
    fileType: "application/pdf",
    fileUrl: "https://storage.test/signed.pdf",
    createdAt: ISO,
    updatedAt: ISO,
    ...overrides,
  });
}

function validValues(overrides: Partial<CertificateFormValues> = {}): CertificateFormValues {
  return {
    sample: "BPC-157 10 mg",
    productId: "",
    lotCode: "",
    purity: "",
    laboratory: "",
    verificationKey: "",
    verificationUrl: "",
    published: false,
    sortOrder: "0",
    ...overrides,
  };
}

describe("parsePurityPercent", () => {
  it.each([
    ["99,74", 99.74],
    ["99.74", 99.74],
    ["99,7", 99.7],
    ["100", 100],
    ["100,00", 100],
    ["0", 0],
    [" 98.5 ", 98.5],
  ])("reads %s as %s", (raw, expected) => {
    expect(parsePurityPercent(raw)).toEqual({ ok: true, value: expected });
  });

  it("treats blank as not stated", () => {
    expect(parsePurityPercent("   ")).toEqual({ ok: true, value: null });
  });

  it.each(["100,01", "101", "99,745", "-1", "abc", "99,", ",5", "1e2", "9 9"])(
    "refuses %s",
    (raw) => {
      expect(parsePurityPercent(raw)).toEqual({ ok: false });
    },
  );
});

describe("buildCertificatePayload", () => {
  it("sends blank optional fields as null and defaults the order to 0", () => {
    const result = buildCertificatePayload(validValues({ sample: "  BPC-157 10 mg ", sortOrder: "" }), "create");

    expect(result).toEqual({
      ok: true,
      mode: "create",
      value: {
        sample: "BPC-157 10 mg",
        productId: null,
        lotCode: null,
        purityPercent: null,
        laboratory: null,
        verificationKey: null,
        verificationUrl: null,
        published: false,
        sortOrder: 0,
      },
    });
  });

  it("builds a complete edit body, parsing a comma purity", () => {
    const result = buildCertificatePayload(
      validValues({
        productId: PRODUCT_ID,
        lotCode: " L-1 ",
        purity: "99,74",
        laboratory: "Janoshik",
        verificationKey: "KEY",
        verificationUrl: "https://janoshik.com/verify/KEY",
        published: true,
        sortOrder: "12",
      }),
      "edit",
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe("edit");
    expect(result.value).toEqual({
      sample: "BPC-157 10 mg",
      productId: PRODUCT_ID,
      lotCode: "L-1",
      purityPercent: 99.74,
      laboratory: "Janoshik",
      verificationKey: "KEY",
      verificationUrl: "https://janoshik.com/verify/KEY",
      published: true,
      sortOrder: 12,
    });
  });

  it("leaves productId out entirely when the picker is not shown", () => {
    const result = buildCertificatePayload(validValues({ productId: PRODUCT_ID }), "edit", {
      includeProduct: false,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).not.toHaveProperty("productId");
  });

  it("reports every problem against its own field", () => {
    const result = buildCertificatePayload(
      validValues({
        sample: "  ",
        purity: "100,5",
        verificationUrl: "http://janoshik.com",
        sortOrder: "-3",
        lotCode: "x".repeat(65),
      }),
      "create",
    );

    expect(result).toEqual({
      ok: false,
      errors: {
        sample: "REQUIRED",
        purity: "INVALID_PURITY",
        verificationUrl: "INVALID_URL",
        sortOrder: "INVALID_SORT_ORDER",
        lotCode: "TOO_LONG",
      },
    });
  });

  it("refuses a sample over 120 characters and an order over 100000", () => {
    const result = buildCertificatePayload(
      validValues({ sample: "x".repeat(121), sortOrder: "100001" }),
      "create",
    );

    expect(result).toEqual({
      ok: false,
      errors: { sample: "TOO_LONG", sortOrder: "INVALID_SORT_ORDER" },
    });
  });

  it("refuses a malformed https link", () => {
    const result = buildCertificatePayload(validValues({ verificationUrl: "https://" }), "create");

    expect(result).toEqual({ ok: false, errors: { verificationUrl: "INVALID_URL" } });
  });
});

describe("toCertificateFormValues", () => {
  it("seeds blank defaults for a new certificate", () => {
    expect(toCertificateFormValues(undefined)).toEqual(validValues({ sample: "" }));
  });

  it("seeds every field from an existing certificate, nulls as empty strings", () => {
    expect(toCertificateFormValues(buildCertificate())).toEqual({
      sample: "BPC-157 10 mg",
      productId: PRODUCT_ID,
      lotCode: "L-2026-01",
      purity: "99.74",
      laboratory: "Janoshik",
      verificationKey: "ABCD1234",
      verificationUrl: "https://janoshik.com/verify/ABCD1234",
      published: true,
      sortOrder: "3",
    });

    const sparse = toCertificateFormValues(
      buildCertificate({ productId: null, lotCode: null, purityPercent: null }),
    );
    expect(sparse.productId).toBe("");
    expect(sparse.lotCode).toBe("");
    expect(sparse.purity).toBe("");
  });

  it("round-trips through the builder unchanged", () => {
    const certificate = buildCertificate();
    const result = buildCertificatePayload(toCertificateFormValues(certificate), "edit");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.purityPercent).toBe(99.74);
    expect(result.value.productId).toBe(PRODUCT_ID);
  });
});

function renderForm(props: Partial<CertificateFormProps> = {}) {
  const onSubmit = vi.fn<CertificateFormProps["onSubmit"]>(async () => undefined);
  render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <CertificateForm onSubmit={onSubmit} {...props} />
    </NextIntlClientProvider>,
  );
  return { onSubmit };
}

describe("CertificateForm", () => {
  it("submits a create payload with the chosen product", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm({ products: [{ id: PRODUCT_ID, name: "BPC-157" }] });

    await user.type(screen.getByRole("textbox", { name: /muestra/i }), "BPC-157 10 mg");
    await user.selectOptions(screen.getByRole("combobox", { name: /producto en cuestión/i }), PRODUCT_ID);
    await user.type(screen.getByRole("textbox", { name: /pureza medida/i }), "99,74");
    await user.click(screen.getByRole("checkbox", { name: /publicado/i }));
    await user.click(screen.getByRole("button", { name: "Crear certificado" }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const submission = onSubmit.mock.calls[0]?.[0];
    expect(submission?.mode).toBe("create");
    expect(submission?.value).toMatchObject({
      sample: "BPC-157 10 mg",
      productId: PRODUCT_ID,
      purityPercent: 99.74,
      published: true,
    });
  });

  it("offers a no-product option first", () => {
    renderForm({ products: [{ id: PRODUCT_ID, name: "BPC-157" }] });

    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveTextContent("— Sin producto —");
  });

  it("hides the product picker when the product list could not be loaded", () => {
    renderForm();

    expect(screen.queryByRole("combobox", { name: /producto en cuestión/i })).not.toBeInTheDocument();
  });

  it("shows a translated purity error and does not submit", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm();

    await user.type(screen.getByRole("textbox", { name: /muestra/i }), "BPC-157");
    await user.type(screen.getByRole("textbox", { name: /pureza medida/i }), "101");
    await user.click(screen.getByRole("button", { name: "Crear certificado" }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(
      screen.getByText(esMessages.admin.certificates.fieldErrors.INVALID_PURITY),
    ).toBeInTheDocument();
  });

  it("seeds the edit form and saves with the edit label", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm({
      certificate: buildCertificate(),
      products: [{ id: PRODUCT_ID, name: "BPC-157" }],
    });

    expect(screen.getByRole("textbox", { name: /muestra/i })).toHaveValue("BPC-157 10 mg");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(onSubmit.mock.calls[0]?.[0].mode).toBe("edit");
  });

  it("keeps a linked product that is missing from the list selectable", () => {
    renderForm({ certificate: buildCertificate(), products: [] });

    expect(screen.getByRole("combobox", { name: /producto en cuestión/i })).toHaveValue(PRODUCT_ID);
  });
});
