import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";

import { PdfjsPreviewRenderer, S3CoaObjectWriter } from "./certificate-preview";

describe("PdfjsPreviewRenderer", () => {
  it("renders a real PDF's first page to a WebP image", async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([595, 842]);
    page.drawText("TEST REPORT", { x: 50, y: 780, size: 28, font: await pdf.embedFont(StandardFonts.Helvetica), color: rgb(0.2, 0.6, 0.3) });
    pdf.addPage([595, 842]);

    const webp = await new PdfjsPreviewRenderer().render(await pdf.save());

    // RIFF....WEBP
    expect(Buffer.from(webp.slice(0, 4)).toString("ascii")).toBe("RIFF");
    expect(Buffer.from(webp.slice(8, 12)).toString("ascii")).toBe("WEBP");
    expect(webp.byteLength).toBeGreaterThan(500);
  }, 30_000);
});

describe("S3CoaObjectWriter", () => {
  const options = {
    endpoint: "https://s3.test",
    bucket: "nexum-coa",
    region: "us-east-1",
    accessKeyId: "AKIA",
    secretAccessKey: "secret",
  };

  it("PUTs the bytes to a presigned URL with the given content type", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
    const writer = new S3CoaObjectWriter(options, { now: () => new Date("2026-10-11T00:00:00Z") }, fetchImpl);

    await writer.put("coa/certificates/x/preview.webp", new Uint8Array([1]), "image/webp");

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/nexum-coa/coa/certificates/x/preview.webp");
    expect(url).toContain("X-Amz-Signature");
    expect(init.method).toBe("PUT");
    expect(init.headers).toEqual({ "content-type": "image/webp" });
  });

  it("throws on a failed write rather than recording a preview that is not there", async () => {
    const writer = new S3CoaObjectWriter(options, { now: () => new Date() }, async () => new Response(null, { status: 403 }));

    await expect(writer.put("k", new Uint8Array([1]), "image/webp")).rejects.toThrow(/403/);
  });
});
