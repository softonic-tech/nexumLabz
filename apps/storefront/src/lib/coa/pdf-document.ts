/**
 * The storefront's ONE door into PDF.js, and a typed adapter over it.
 *
 * WHY PDF.JS AND NOT AN `<iframe>`: Android Chrome does not render a PDF in an
 * iframe at all (it offers a download), and iOS Safari renders only the first
 * page. The certificate of analysis has to be readable, every page, on the
 * phones most customers arrive on — so the page draws it itself, to canvas.
 *
 * LAZY, ALWAYS. `pdfjs-dist` is several hundred kilobytes; it is imported
 * inside `openPdfDocument`, never at module scope, so a product page carries
 * none of it until a customer actually opens a certificate. Webpack splits the
 * dynamic import into its own chunk.
 *
 * THE LEGACY BUILD, deliberately. PDF.js's default ("modern") build targets
 * only the newest browser releases; the legacy build carries the polyfills an
 * iPhone that is a couple of iOS versions behind needs. The cost is paid only
 * by someone who opens a certificate.
 *
 * THE WORKER is resolved with `new URL(..., import.meta.url)`, the pattern
 * webpack (and so Next) recognises as an asset reference: the worker file is
 * emitted under `/_next/static/media/` with a content hash and this expression
 * becomes its URL — no copy step, no CDN, no version drift between the API
 * module and its worker (they come from the same installed package).
 *
 * THE NARROW INTERFACE is the point: PDF.js's own types carry `any` in
 * several places (`transform: any[]`, `annotationCanvasMap`), and the
 * component needs four operations. Everything outside this file sees only the
 * shapes below, and the component's tests mock this library at exactly this
 * boundary.
 */

/** A page's size at scale 1 — PDF points, which the viewer treats as CSS px before zoom. */
export interface PdfPageSize {
  readonly width: number;
  readonly height: number;
}

/** One in-flight draw. `cancel` is safe to call after it settles. */
export interface PdfRenderTask {
  readonly promise: Promise<void>;
  cancel(): void;
}

export interface PdfPage {
  readonly size: PdfPageSize;
  /** Draws the page onto `canvas` at `scale` device pixels per PDF point. */
  render(canvas: HTMLCanvasElement, scale: number): PdfRenderTask;
}

export interface PdfDocumentHandle {
  readonly pageCount: number;
  /** 1-based, as PDF.js numbers pages. */
  getPage(pageNumber: number): Promise<PdfPage>;
  destroy(): Promise<void>;
}

let workerConfigured = false;

/**
 * Parse `data` (the certificate's bytes) into a document.
 *
 * `data` is TRANSFERRED to the PDF.js worker and detached here: the caller
 * must not reuse the array (the viewer keeps the returned handle instead).
 */
export async function openPdfDocument(data: Uint8Array): Promise<PdfDocumentHandle> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");

  if (!workerConfigured) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
    workerConfigured = true;
  }

  const loadingTask = pdfjs.getDocument({
    data,
    // The certificate is an uploaded file; nothing in it gets to run as code.
    isEvalSupported: false,
    // No annotation forms, no scripting: this is a read-only viewer.
    enableXfa: false,
  });

  let document: Awaited<typeof loadingTask.promise>;
  try {
    document = await loadingTask.promise;
  } catch (error) {
    await loadingTask.destroy();
    throw error;
  }

  return {
    pageCount: document.numPages,
    async getPage(pageNumber: number): Promise<PdfPage> {
      const page = await document.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      return {
        size: { width: base.width, height: base.height },
        render(canvas: HTMLCanvasElement, scale: number): PdfRenderTask {
          const task = page.render({ canvas, viewport: page.getViewport({ scale }) });
          return { promise: task.promise, cancel: () => task.cancel() };
        },
      };
    },
    destroy: () => loadingTask.destroy(),
  };
}
