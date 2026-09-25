import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The typed adapter over PDF.js. Mocked at the library's module boundary;
 * what is pinned is the configuration the viewer depends on (worker URL from
 * the same package, no eval, data passed as bytes), the narrow shapes it
 * hands back, and that a document PDF.js cannot parse does not leak its
 * loading task.
 */

const pdfjs = vi.hoisted(() => ({
  getDocument: vi.fn(),
  GlobalWorkerOptions: { workerSrc: "" },
}));

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  getDocument: pdfjs.getDocument,
  GlobalWorkerOptions: pdfjs.GlobalWorkerOptions,
}));

import { openPdfDocument } from "./pdf-document";

const BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46]);

beforeEach(() => {
  pdfjs.getDocument.mockReset();
});

describe("openPdfDocument", () => {
  it("configures the worker from the installed package and parses the bytes without eval", async () => {
    const render = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }));
    const getViewport = vi.fn(({ scale }: { scale: number }) => ({ width: 612 * scale, height: 792 * scale }));
    const destroy = vi.fn(async () => undefined);
    pdfjs.getDocument.mockReturnValueOnce({
      promise: Promise.resolve({ numPages: 2, getPage: async () => ({ getViewport, render }) }),
      destroy,
    });

    const document = await openPdfDocument(BYTES);

    expect(pdfjs.GlobalWorkerOptions.workerSrc).toMatch(/pdfjs-dist\/legacy\/build\/pdf\.worker\.min\.mjs$/);
    expect(pdfjs.getDocument).toHaveBeenCalledWith(
      expect.objectContaining({ data: BYTES, isEvalSupported: false }),
    );
    expect(document.pageCount).toBe(2);

    const page = await document.getPage(1);
    expect(page.size).toEqual({ width: 612, height: 792 });

    const canvas = window.document.createElement("canvas");
    page.render(canvas, 2);
    expect(getViewport).toHaveBeenLastCalledWith({ scale: 2 });
    expect(render).toHaveBeenCalledWith({ canvas, viewport: { width: 1224, height: 1584 } });

    await document.destroy();
    expect(destroy).toHaveBeenCalled();
  });

  it("destroys the loading task when PDF.js cannot parse the file", async () => {
    const destroy = vi.fn(async () => undefined);
    pdfjs.getDocument.mockReturnValueOnce({
      promise: Promise.reject(new Error("Invalid PDF structure")),
      destroy,
    });

    await expect(openPdfDocument(BYTES)).rejects.toThrow("Invalid PDF structure");
    expect(destroy).toHaveBeenCalled();
  });
});
