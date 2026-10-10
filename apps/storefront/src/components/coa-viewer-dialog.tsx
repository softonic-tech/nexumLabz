"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

import { fetchCoaPdf } from "@/lib/api/coa";
import { isApiError } from "@/lib/api/http";
import { useModalDialog } from "@/lib/dialog/use-modal-dialog";
import {
  openPdfDocument,
  type PdfDocumentHandle,
  type PdfPage,
} from "@/lib/coa/pdf-document";

/**
 * "Ver certificado de análisis", read IN THE PAGE.
 *
 * THE TRIGGER IS A REAL LINK to the API's stable 302 (`href`), opening in a
 * new tab. Without JavaScript — or with a modifier-click / middle-click — it
 * does exactly that and nothing else. With JavaScript, a plain click opens the
 * dialog instead, which draws the PDF with PDF.js: an `<iframe>` cannot be
 * used, because Android Chrome does not render a PDF inside one and iOS Safari
 * shows only its first page.
 *
 * WHAT THE PRODUCT PAGE PAYS: nothing until the click. `pdfjs-dist` is behind
 * a dynamic import in `openPdfDocument`, reached only from the load effect
 * below, which runs only while the dialog is open.
 *
 * THE MECHANICS are the storefront's one dialog implementation
 * (`useModalDialog`, extracted from `CartDrawer`): focus moves to the panel
 * and back to this trigger on close, Tab is trapped, Escape closes, the page
 * behind is `inert` and the body does not scroll.
 *
 * RENDERING: every page gets a placeholder of its exact size up front (so the
 * scrollbar and "Página X de N" are right immediately), and a page is drawn
 * only while it is near the viewport (IntersectionObserver) — and its canvas
 * released again once it scrolls far away, which is what keeps a long
 * document from exhausting a phone's canvas memory. Pages are drawn at the
 * device pixel ratio, fitted to the width, with −/+/fit zoom on top.
 */

export interface CoaViewerProps {
  /** The document's bytes route on the PUBLIC API origin. */
  readonly fileUrl: string;
  /**
   * A PDF goes through PDF.js; an image (a laboratory report saved as
   * JPG/PNG/WebP) is shown as an <img> with the same zoom controls.
   */
  readonly kind?: "pdf" | "image";
  /** Already resolved for the active locale (`productName`). */
  readonly productName: string;
  /** The no-JS link, "Descargar" and the error fallback. */
  readonly href: string;
  readonly children: ReactNode;
  readonly className?: string;
  /**
   * For a SECOND trigger beside a labelled one (a clickable preview next to an
   * "enlarge" button): kept out of the tab order and the accessibility tree,
   * so keyboard and screen-reader users meet the one labelled link.
   */
  readonly duplicateTrigger?: boolean;
}

/** Multipliers of the fit-to-width scale; `1` IS "fit". */
export const COA_ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3] as const;
const FIT_ZOOM = 1;

/**
 * The most device pixels one page's canvas may hold. iOS Safari refuses a
 * canvas above ~16.7 M pixels (it silently draws nothing); a zoomed-in page at
 * a 3× pixel ratio passes that easily, so the ratio is lowered to fit instead.
 */
const MAX_CANVAS_PIXELS = 16_000_000;

type ViewerState =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly pages: readonly PdfPage[] }
  | { readonly status: "error"; readonly notFound: boolean };

export function CoaViewer({
  fileUrl,
  kind = "pdf",
  productName,
  href,
  children,
  className,
  duplicateTrigger = false,
}: CoaViewerProps) {
  const [open, setOpen] = useState(false);

  function handleClick(event: MouseEvent<HTMLAnchorElement>): void {
    // A modified or non-primary click keeps its native meaning — a new tab,
    // a new window, a download — which is exactly what the link promises.
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    setOpen(true);
  }

  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        onClick={handleClick}
        aria-haspopup="dialog"
        className={className}
        {...(duplicateTrigger ? { tabIndex: -1, "aria-hidden": true } : {})}
      >
        {children}
      </a>
      {open && (
        <CoaViewerDialog
          fileUrl={fileUrl}
          kind={kind}
          productName={productName}
          href={href}
          onClose={close}
        />
      )}
    </>
  );
}

interface CoaViewerDialogProps {
  readonly fileUrl: string;
  readonly kind: "pdf" | "image";
  readonly productName: string;
  readonly href: string;
  readonly onClose: () => void;
}

function CoaViewerDialog({ fileUrl, kind, productName, href, onClose }: CoaViewerDialogProps) {
  const t = useTranslations("product.specs.coaViewer");
  const titleId = useId();
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pagesRef = useRef<HTMLDivElement | null>(null);

  const [mounted, setMounted] = useState(false);
  const [state, setState] = useState<ViewerState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [zoom, setZoom] = useState<number>(FIT_ZOOM);
  const [availableWidth, setAvailableWidth] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    setMounted(true);
  }, []);

  useModalDialog({ open: true, mounted, onClose, overlayRef, panelRef });

  /**
   * Fetch the bytes, then — and only then — load PDF.js and parse them. The
   * document is destroyed when the dialog closes (or a retry replaces it), so
   * its worker does not outlive the dialog; reopening re-reads the bytes from
   * the browser cache (`private, max-age=300`).
   */
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    let loaded: PdfDocumentHandle | null = null;

    // An image needs no parsing: the <img> below loads it, and reports a
    // failure through its own onError.
    if (kind === "image") {
      setState({ status: "ready", pages: [] });
      return;
    }
    setState({ status: "loading" });

    void (async () => {
      try {
        const bytes = await fetchCoaPdf(fileUrl, controller.signal);
        if (cancelled) return;
        const document = await openPdfDocument(bytes);
        loaded = document;
        if (cancelled) {
          void document.destroy();
          return;
        }
        const pages = await Promise.all(
          Array.from({ length: document.pageCount }, (_, index) => document.getPage(index + 1)),
        );
        if (cancelled) return;
        setCurrentPage(1);
        setState({ status: "ready", pages });
      } catch (error) {
        if (cancelled) return;
        setState({ status: "error", notFound: isApiError(error) && error.isNotFound });
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      if (loaded !== null) void loaded.destroy();
    };
  }, [fileUrl, kind, attempt]);

  /**
   * The width a page is fitted to: the scroll area minus its padding. Tracked
   * with a ResizeObserver where there is one (rotation, desktop resize), with
   * a window `resize` listener as the fallback.
   */
  useEffect(() => {
    const scroller = scrollRef.current;
    if (scroller === null || state.status !== "ready") return;

    function measure(): void {
      if (scroller === null) return;
      const inner = pagesRef.current;
      let padding = 0;
      if (inner !== null) {
        const style = window.getComputedStyle(inner);
        padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      }
      setAvailableWidth(Math.max(0, scroller.clientWidth - padding));
    }

    measure();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(measure);
      observer.observe(scroller);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [state.status]);

  /** "Página X de N": the last page whose top has passed the upper third of the view. */
  const handleScroll = useCallback(() => {
    const scroller = scrollRef.current;
    const inner = pagesRef.current;
    if (scroller === null || inner === null) return;
    const line = scroller.scrollTop + scroller.clientHeight / 3;
    const wrappers = Array.from(inner.querySelectorAll<HTMLElement>("[data-page-number]"));
    let page = 1;
    for (const wrapper of wrappers) {
      if (wrapper.offsetTop <= line) page = Number(wrapper.dataset["pageNumber"] ?? "1");
    }
    setCurrentPage(page);
  }, []);

  const zoomIndex = COA_ZOOM_STEPS.findIndex((step) => step === zoom);
  const ready = state.status === "ready";
  const canZoomOut = ready && zoomIndex > 0;
  const canZoomIn = ready && zoomIndex < COA_ZOOM_STEPS.length - 1;

  function stepZoom(direction: -1 | 1): void {
    const next = COA_ZOOM_STEPS[zoomIndex + direction];
    if (next !== undefined) setZoom(next);
  }

  if (!mounted) return null;

  const pageCount = state.status !== "ready" ? 0 : kind === "image" ? 1 : state.pages.length;
  const controlClass =
    "inline-flex h-8 min-w-8 items-center justify-center border border-line bg-base px-2 text-ink transition-colors hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-line disabled:hover:text-ink";

  return createPortal(
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-stretch justify-center sm:items-center sm:p-6"
    >
      {/* Decorative: it duplicates the close button and Escape. */}
      <div aria-hidden="true" onClick={onClose} className="coa-viewer__scrim absolute inset-0 bg-ink/60" />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid="coa-viewer"
        // A full-screen sheet on a phone; a large centred panel from `sm` up.
        className="coa-viewer__panel relative flex h-full w-full flex-col bg-paper outline-none sm:h-[min(92vh,1100px)] sm:max-w-5xl sm:border sm:border-line sm:shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <h2 id={titleId} className="min-w-0 font-serif text-xl leading-tight text-ink sm:text-2xl">
            {t("title", { product: productName })}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("close")}
            className="shrink-0 border border-line px-3 py-1 text-sm text-muted transition-colors hover:border-accent hover:text-ink"
          >
            ✕
          </button>
        </div>

        <div
          role="group"
          aria-label={t("toolbar")}
          className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-2 font-mono text-[11px] uppercase tracking-[0.1em] text-muted sm:px-5"
        >
          <span data-testid="coa-page-indicator" className="min-w-[8rem]">
            {ready ? t("pageIndicator", { current: currentPage, total: pageCount }) : "\u00A0"}
          </span>

          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={() => stepZoom(-1)}
              disabled={!canZoomOut}
              aria-label={t("zoomOut")}
              className={controlClass}
            >
              −
            </button>
            <span data-testid="coa-zoom-level" aria-live="polite" className="w-14 text-center text-ink">
              {t("zoomLevel", { percent: Math.round(zoom * 100) })}
            </span>
            <button
              type="button"
              onClick={() => stepZoom(1)}
              disabled={!canZoomIn}
              aria-label={t("zoomIn")}
              className={controlClass}
            >
              +
            </button>
            <button
              type="button"
              onClick={() => setZoom(FIT_ZOOM)}
              disabled={!ready || zoom === FIT_ZOOM}
              aria-pressed={zoom === FIT_ZOOM}
              className={controlClass}
            >
              {t("zoomFit")}
            </button>
          </div>

          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center border border-line bg-base px-3 text-accent transition-colors hover:border-accent"
          >
            {t("download")}
          </a>
        </div>

        <div
          ref={scrollRef}
          onScroll={handleScroll}
          data-testid="coa-viewer-scroll"
          className="relative min-h-0 flex-1 overflow-auto overscroll-contain bg-surface"
        >
          {state.status === "loading" && <LoadingSkeleton label={t("loading")} />}

          {state.status === "error" && (
            <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-4 px-6 py-16 text-center">
              <p className="text-sm text-ink">{state.notFound ? t("notFound") : t("error")}</p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                {!state.notFound && (
                  <button
                    type="button"
                    onClick={() => setAttempt((value) => value + 1)}
                    className="bg-accent px-4 py-2 font-mono text-[11px] uppercase tracking-[0.1em] text-paper transition-colors hover:bg-accent-ink"
                  >
                    {t("retry")}
                  </button>
                )}
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  className="border border-line bg-base px-4 py-2 font-mono text-[11px] uppercase tracking-[0.1em] text-accent transition-colors hover:border-accent"
                >
                  {t("openInNewTab")}
                </a>
              </div>
            </div>
          )}

          {state.status === "ready" && kind === "image" && (
            <div
              ref={pagesRef}
              data-testid="coa-pages"
              className="mx-auto flex w-max min-w-full flex-col items-center p-3 sm:p-6"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- a private, API-served document, not an optimisable asset */}
              <img
                key={attempt}
                src={fileUrl}
                alt={t("title", { product: productName })}
                data-page-number="1"
                className="block h-auto max-w-none border border-line bg-base shadow-sm"
                style={availableWidth > 0 ? { width: Math.round(availableWidth * zoom) } : { width: "100%" }}
                onError={() => setState({ status: "error", notFound: false })}
              />
            </div>
          )}

          {state.status === "ready" && kind === "pdf" && (
            <div
              ref={pagesRef}
              data-testid="coa-pages"
              className="mx-auto flex w-max min-w-full flex-col items-center gap-4 p-3 sm:p-6"
            >
              {state.pages.map((page, index) => {
                const fitScale = availableWidth > 0 ? availableWidth / page.size.width : 1;
                return (
                  <PdfPageView
                    key={index}
                    page={page}
                    pageNumber={index + 1}
                    label={t("pageLabel", { page: index + 1, total: pageCount })}
                    cssScale={fitScale * zoom}
                    rootRef={scrollRef}
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function LoadingSkeleton({ label }: { readonly label: string }) {
  return (
    <div role="status" className="mx-auto flex max-w-3xl flex-col items-center gap-4 p-3 sm:p-6">
      <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted">{label}</p>
      <div aria-hidden="true" className="aspect-[1/1.414] w-full animate-pulse border border-line bg-base" />
    </div>
  );
}

interface PdfPageViewProps {
  readonly page: PdfPage;
  readonly pageNumber: number;
  readonly label: string;
  /** CSS pixels per PDF point, zoom included. */
  readonly cssScale: number;
  readonly rootRef: { readonly current: HTMLElement | null };
}

/**
 * One page: a placeholder of the page's exact CSS size, and a canvas drawn
 * only while the page is near the viewport.
 *
 * Without IntersectionObserver (old browsers, jsdom) every page simply counts
 * as visible — correct, only less frugal.
 */
function PdfPageView({ page, pageNumber, label, cssScale, rootRef }: PdfPageViewProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === "undefined");
  const [rendered, setRendered] = useState(false);

  const cssWidth = Math.max(1, Math.floor(page.size.width * cssScale));
  const cssHeight = Math.max(1, Math.floor(page.size.height * cssScale));

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (wrapper === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) setVisible(entry.isIntersecting);
      },
      // A screen's height of lead in both directions, so a page is usually
      // drawn before it scrolls into view.
      { root: rootRef.current, rootMargin: "100% 0px" },
    );
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, [rootRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;

    if (!visible) {
      // Far off screen: give the pixels back. The wrapper keeps its size.
      canvas.width = 0;
      canvas.height = 0;
      setRendered(false);
      return;
    }

    const deviceRatio = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
    const pixelRatio = Math.min(
      deviceRatio,
      Math.sqrt(MAX_CANVAS_PIXELS / (cssWidth * cssHeight)),
    );
    canvas.width = Math.floor(cssWidth * pixelRatio);
    canvas.height = Math.floor(cssHeight * pixelRatio);

    let active = true;
    setRendered(false);
    const task = page.render(canvas, cssScale * pixelRatio);
    task.promise.then(
      () => {
        if (active) setRendered(true);
      },
      () => {
        // Cancelled by a zoom, a scroll-away or the dialog closing — or a
        // page PDF.js could not draw, which stays a blank sheet of the right
        // size rather than failing the whole document.
      },
    );
    return () => {
      active = false;
      task.cancel();
    };
  }, [page, visible, cssScale, cssWidth, cssHeight]);

  return (
    <div
      ref={wrapperRef}
      data-page-number={pageNumber}
      data-testid="coa-page"
      data-rendered={rendered ? "true" : "false"}
      className="relative shrink-0 border border-line bg-paper shadow-sm"
      style={{ width: cssWidth, height: cssHeight }}
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={label}
        className="block h-full w-full"
      />
    </div>
  );
}
