"use client";

import { useEffect, useRef, useState } from "react";

import { fetchCoaPdf } from "@/lib/api/coa";
import { openPdfDocument, type PdfDocumentHandle } from "@/lib/coa/pdf-document";

interface CoaThumbnailProps {
  /** The document's bytes route on the public API origin. */
  readonly fileUrl: string;
  readonly kind: "pdf" | "image";
}

/**
 * The document preview on a certificate card: an image report is shown as
 * itself (lazy-loaded by the browser); a PDF has its first page drawn by
 * PDF.js into a canvas.
 *
 * LAZY: nothing is fetched until the card nears the viewport, so a page of
 * twenty certificates does not download twenty PDFs (and load PDF.js) on
 * arrival. Same bytes route and same wrapper as `CoaViewer`, whose dialog is
 * the accessible way to read the document; this preview is decorative
 * (`aria-hidden`) and degrades to an empty sheet if anything fails.
 */
export function CoaThumbnail({ fileUrl, kind }: CoaThumbnailProps) {
  if (kind === "image") {
    return (
      <div className="coa-thumb" aria-hidden="true" data-rendered="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- a private, API-served document, not an optimisable asset */}
        <img src={fileUrl} alt="" loading="lazy" className="coa-thumb__canvas coa-thumb__image" />
      </div>
    );
  }
  return <PdfThumbnail fileUrl={fileUrl} />;
}

function PdfThumbnail({ fileUrl }: { readonly fileUrl: string }) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    const frame = frameRef.current;
    if (frame === null) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    let cancelled = false;
    let document: PdfDocumentHandle | null = null;
    let cancelRender: (() => void) | null = null;

    void (async () => {
      try {
        const bytes = await fetchCoaPdf(fileUrl, controller.signal);
        if (cancelled) return;
        document = await openPdfDocument(bytes);
        if (cancelled) return;
        const page = await document.getPage(1);
        const canvas = canvasRef.current;
        const frame = frameRef.current;
        if (cancelled || canvas === null || frame === null) return;

        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        const cssWidth = frame.clientWidth;
        const scale = cssWidth / page.size.width;
        canvas.width = Math.floor(cssWidth * pixelRatio);
        canvas.height = Math.floor(page.size.height * scale * pixelRatio);
        const task = page.render(canvas, scale * pixelRatio);
        cancelRender = () => task.cancel();
        await task.promise;
        if (!cancelled) setRendered(true);
      } catch {
        // Decorative: the card's text and buttons still work without it.
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      cancelRender?.();
      if (document !== null) void document.destroy();
    };
  }, [visible, fileUrl]);

  return (
    <div ref={frameRef} className="coa-thumb" aria-hidden="true" data-rendered={rendered}>
      <canvas ref={canvasRef} className="coa-thumb__canvas" />
    </div>
  );
}
