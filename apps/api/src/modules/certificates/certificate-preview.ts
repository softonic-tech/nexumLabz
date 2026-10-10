import { dirname, join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";

import type { Clock } from "../auth/ports/clock.port";
import { presignPutUrl } from "../media/s3-presigner";

/**
 * The storefront card's document preview, rendered ONCE on the server.
 *
 * Rasterising each PDF in the shopper's browser meant downloading the 1.2 MB
 * PDF.js engine before anything appeared — about 7.5 s of blank sheets on a
 * 4G connection, which read as "the certificates don't load". Page one is
 * instead drawn here (same PDF.js, with @napi-rs/canvas, ~0.2 s) to a ~45 KB
 * WebP, stored beside the document and served as a plain image.
 */

export const CERTIFICATE_PREVIEW_RENDERER = Symbol("CERTIFICATE_PREVIEW_RENDERER");
export const COA_OBJECT_WRITER = Symbol("COA_OBJECT_WRITER");

export const PREVIEW_CONTENT_TYPE = "image/webp";

/** Page one of a PDF as WebP bytes. */
export interface CertificatePreviewRenderer {
  render(pdf: Uint8Array): Promise<Uint8Array>;
}

/** A server-side write into the private COA bucket. */
export interface CoaObjectWriter {
  put(objectKey: string, bytes: Uint8Array, contentType: string): Promise<void>;
}

/** Wide enough for a sharp card on a 2x screen, small enough to load instantly. */
const PREVIEW_WIDTH_PX = 900;
const WEBP_QUALITY = 82;

/**
 * PDF.js's bundled metrics for the 14 standard PDF fonts. A report that uses
 * Helvetica/Times without embedding them renders blank text otherwise. On
 * Node PDF.js reads this as a filesystem path; the trailing slash matters.
 */
function standardFontDataPath(): string {
  return `${join(dirname(require.resolve("pdfjs-dist/package.json")), "standard_fonts")}/`;
}

export class PdfjsPreviewRenderer implements CertificatePreviewRenderer {
  async render(pdf: Uint8Array): Promise<Uint8Array> {
    // The legacy build is the one PDF.js supports on Node. Loaded on first use
    // only, so an API that never renders a preview never pays for it.
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    // A copy: PDF.js takes ownership of (and may detach) the buffer it is given.
    const document = await pdfjs.getDocument({
      data: new Uint8Array(pdf),
      isEvalSupported: false,
      standardFontDataUrl: standardFontDataPath(),
    }).promise;
    try {
      const page = await document.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: PREVIEW_WIDTH_PX / base.width });
      const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
      // PDF.js types its target as the DOM canvas (absent from this Node
      // program's types); on Node it draws into @napi-rs/canvas, which
      // implements the same 2D API. This is the one place the two meet.
      type RenderParameters = Parameters<typeof page.render>[0];
      const parameters = { canvas, viewport } as unknown as RenderParameters;
      await page.render(parameters).promise;
      return new Uint8Array(await canvas.encode("webp", WEBP_QUALITY));
    } finally {
      await document.destroy();
    }
  }
}

export class CoaObjectWriteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CoaObjectWriteError";
  }
}

export interface S3CoaObjectWriterOptions {
  readonly endpoint: string;
  readonly bucket: string;
  readonly region: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

const SERVER_URL_TTL_SECONDS = 60;

/** Same presign-then-fetch PUT as `S3LabelStorage`, for any content type. */
export class S3CoaObjectWriter implements CoaObjectWriter {
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly options: S3CoaObjectWriterOptions,
    private readonly clock: Clock,
    fetchImpl?: typeof fetch,
  ) {
    this.fetchImpl = fetchImpl ?? ((input, init) => fetch(input, init));
  }

  async put(objectKey: string, bytes: Uint8Array, contentType: string): Promise<void> {
    const url = presignPutUrl({
      ...this.options,
      objectKey,
      expiresInSeconds: SERVER_URL_TTL_SECONDS,
      now: this.clock.now(),
    });
    // `content-type` is not a signed header, so it may be set here; S3 stores it.
    const response = await this.fetchImpl(url, {
      method: "PUT",
      headers: { "content-type": contentType },
      body: bytes,
    });
    if (!response.ok) {
      throw new CoaObjectWriteError(`Storing ${objectKey} failed with status ${String(response.status)}`);
    }
  }
}
