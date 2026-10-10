import "reflect-metadata";
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@nexum/db";
import { describe, expect, it, vi } from "vitest";

import { CertificatesService } from "./certificates.service";

type Mock = ReturnType<typeof vi.fn>;

const ID = "11111111-1111-4111-8111-111111111111";
const PRODUCT_ID = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-10-10T12:00:00.000Z");

function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: ID,
    productId: null,
    sample: "BPC-157 10 mg",
    lotCode: "BPC10-001",
    purityPercent: new Prisma.Decimal("99.74"),
    laboratory: "Janoshik",
    verificationKey: "JW6VRH2XBBNI",
    verificationUrl: "https://janoshik.com/verify/?key=JW6VRH2XBBNI",
    fileObjectKey: null,
    fileContentType: null,
    published: false,
    sortOrder: 0,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

interface Fakes {
  certificate: {
    findMany: Mock;
    findUnique: Mock;
    findFirst: Mock;
    create: Mock;
    update: Mock;
    deleteMany: Mock;
    updateMany: Mock;
  };
  product: { findFirst: Mock };
  read: Mock;
  render: Mock;
  put: Mock;
}

function build(overrides: Partial<Fakes["certificate"]> & { product?: Mock } = {}): {
  service: CertificatesService;
  fakes: Fakes;
} {
  const { product, ...certificateOverrides } = overrides;
  const fakes: Fakes = {
    certificate: {
      findMany: vi.fn(async () => [row()]),
      findUnique: vi.fn(async () => row()),
      findFirst: vi.fn(async () => row()),
      create: vi.fn(async () => row()),
      update: vi.fn(async () => row()),
      deleteMany: vi.fn(async () => ({ count: 1 })),
      updateMany: vi.fn(async () => ({ count: 1 })),
      ...certificateOverrides,
    },
    product: { findFirst: product ?? vi.fn(async () => ({ id: PRODUCT_ID })) },
    read: vi.fn(async () => new Uint8Array([1, 2, 3])),
    render: vi.fn(async () => new Uint8Array([9, 9])),
    put: vi.fn(async () => undefined),
  };
  const config = {
    S3_ENDPOINT: "https://s3.test",
    S3_BUCKET_COA: "nexum-coa",
    S3_ACCESS_KEY_ID: "AKIA",
    S3_SECRET_ACCESS_KEY: "secret",
  };
  const service = new CertificatesService(
    { certificate: fakes.certificate, product: fakes.product } as never,
    config,
    { now: () => NOW },
    { read: fakes.read },
    { render: fakes.render },
    { put: fakes.put },
  );
  return { service, fakes };
}

describe("CertificatesService — admin", () => {
  it("maps a row for the dashboard: purity as a number, no file yet", async () => {
    const { service } = build();

    const certificate = await service.getAdmin(ID);

    expect(certificate).toMatchObject({ id: ID, purityPercent: 99.74, fileType: null, fileUrl: null });
  });

  it("signs a preview URL once a file is attached", async () => {
    const { service } = build({
      findUnique: vi.fn(async () =>
        row({ fileObjectKey: `coa/certificates/${ID}/a.png`, fileContentType: "image/png" }),
      ),
    });

    const certificate = await service.getAdmin(ID);

    expect(certificate.fileType).toBe("image/png");
    expect(certificate.fileUrl).toContain("X-Amz-Signature");
  });

  it("creates with only the fields sent, and refuses an unknown product", async () => {
    const { service, fakes } = build();
    await service.create({ sample: "TB-500 5 mg", published: true });
    expect(fakes.certificate.create).toHaveBeenCalledWith({ data: { sample: "TB-500 5 mg", published: true } });

    const missing = build({ product: vi.fn(async () => null) });
    await expect(missing.service.create({ sample: "x", productId: PRODUCT_ID })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("updates only what was sent — an omitted sample is never blanked", async () => {
    const { service, fakes } = build();

    await service.update(ID, { lotCode: null, sortOrder: 3 });

    expect(fakes.certificate.update).toHaveBeenCalledWith({
      where: { id: ID },
      data: { lotCode: null, sortOrder: 3 },
    });
  });

  it("404s an unknown certificate on update and delete", async () => {
    const { service } = build({
      findUnique: vi.fn(async () => null),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    });

    await expect(service.update(ID, { sample: "x" })).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.delete(ID)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("issues an upload key under this certificate with the type's extension", async () => {
    const { service } = build();

    const result = await service.createUploadUrl(ID, { contentType: "image/jpeg", sizeBytes: 1000 });

    expect(result.objectKey).toMatch(new RegExp(`^coa/certificates/${ID}/[0-9A-Za-z-]+\\.jpg$`));
    expect(result.uploadUrl).toContain("X-Amz-Signature");
  });

  it("attaches only a key issued for THIS certificate whose extension matches the type", async () => {
    const { service, fakes } = build();
    const key = `coa/certificates/${ID}/2026-10-10T12-00-00-000Z-abcd.pdf`;

    await service.attachFile(ID, { objectKey: key, contentType: "application/pdf" });
    expect(fakes.certificate.update).toHaveBeenCalledWith({
      where: { id: ID },
      data: { fileObjectKey: key, fileContentType: "application/pdf", previewObjectKey: null },
    });

    for (const [objectKey, contentType] of [
      [`coa/certificates/${PRODUCT_ID}/x.pdf`, "application/pdf"],
      [`coa/certificates/${ID}/../${PRODUCT_ID}/x.pdf`, "application/pdf"],
      [key, "image/png"],
      [`coa/products/${PRODUCT_ID}/x.pdf`, "application/pdf"],
    ] as const) {
      await expect(service.attachFile(ID, { objectKey, contentType })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
  });
});

describe("CertificatesService — public", () => {
  it("lists only published certificates with a file, with the product's names", async () => {
    const { service, fakes } = build({
      findMany: vi.fn(async () => [
        row({
          published: true,
          fileObjectKey: "k",
          fileContentType: "application/pdf",
          productId: PRODUCT_ID,
          product: {
            slug: "bpc-157",
            deletedAt: null,
            translations: [{ locale: "es", name: "BPC-157" }, { locale: "xx", name: "dropped" }],
          },
        }),
      ]),
    });

    const items = await service.listPublic();

    expect(fakes.certificate.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { published: true, fileObjectKey: { not: null }, fileContentType: { not: null } },
      }),
    );
    expect(items).toEqual([
      {
        id: ID,
        sample: "BPC-157 10 mg",
        lotCode: "BPC10-001",
        purityPercent: 99.74,
        laboratory: "Janoshik",
        verificationKey: "JW6VRH2XBBNI",
        verificationUrl: "https://janoshik.com/verify/?key=JW6VRH2XBBNI",
        fileType: "application/pdf",
        product: { slug: "bpc-157", translations: [{ locale: "es", name: "BPC-157" }] },
      },
    ]);
  });

  it("serves the document of a published certificate, and 404s anything else", async () => {
    const shown = build({
      findFirst: vi.fn(async () => ({ fileObjectKey: "k", fileContentType: "image/webp" })),
    });
    await expect(shown.service.publicFile(ID)).resolves.toEqual({
      bytes: new Uint8Array([1, 2, 3]),
      contentType: "image/webp",
    });
    expect(shown.fakes.certificate.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: ID, published: true } }),
    );

    for (const found of [null, { fileObjectKey: null, fileContentType: null }]) {
      const hidden = build({ findFirst: vi.fn(async () => found) });
      await expect(hidden.service.publicFile(ID)).rejects.toBeInstanceOf(NotFoundException);
      expect(hidden.fakes.read).not.toHaveBeenCalled();
    }
  });
});

describe("CertificatesService — preview", () => {
  const FILE = `coa/certificates/${ID}/doc.pdf`;

  it("renders a PDF's first page on the first request, stores it, and records it against THAT file", async () => {
    const { service, fakes } = build({
      findFirst: vi.fn(async () => ({ fileObjectKey: FILE, fileContentType: "application/pdf", previewObjectKey: null })),
    });

    const preview = await service.publicPreview(ID);

    expect(preview).toEqual({ bytes: new Uint8Array([9, 9]), contentType: "image/webp" });
    expect(fakes.read).toHaveBeenCalledWith(FILE);
    const [key, bytes, type] = fakes.put.mock.calls[0] as [string, Uint8Array, string];
    expect(key).toMatch(new RegExp(`^coa/certificates/${ID}/preview-[0-9A-Za-z-]+\\.webp$`));
    expect(bytes).toEqual(new Uint8Array([9, 9]));
    expect(type).toBe("image/webp");
    expect(fakes.certificate.updateMany).toHaveBeenCalledWith({
      where: { id: ID, fileObjectKey: FILE },
      data: { previewObjectKey: key },
    });
  });

  it("serves a stored preview without rendering again", async () => {
    const { service, fakes } = build({
      findFirst: vi.fn(async () => ({ fileObjectKey: FILE, fileContentType: "application/pdf", previewObjectKey: "p.webp" })),
    });

    await expect(service.publicPreview(ID)).resolves.toEqual({
      bytes: new Uint8Array([1, 2, 3]),
      contentType: "image/webp",
    });
    expect(fakes.read).toHaveBeenCalledWith("p.webp");
    expect(fakes.render).not.toHaveBeenCalled();
  });

  it("uses an image document as its own preview", async () => {
    const { service, fakes } = build({
      findFirst: vi.fn(async () => ({ fileObjectKey: "img.png", fileContentType: "image/png", previewObjectKey: null })),
    });

    await expect(service.publicPreview(ID)).resolves.toEqual({
      bytes: new Uint8Array([1, 2, 3]),
      contentType: "image/png",
    });
    expect(fakes.render).not.toHaveBeenCalled();
  });

  it("404s an unpublished or document-less certificate without rendering", async () => {
    const { service, fakes } = build({ findFirst: vi.fn(async () => null) });

    await expect(service.publicPreview(ID)).rejects.toBeInstanceOf(NotFoundException);
    expect(fakes.render).not.toHaveBeenCalled();
  });
});
