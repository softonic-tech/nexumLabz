import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import esMessages from "../../messages/es.json";
import enMessages from "../../messages/en.json";
import { ApiError } from "@/lib/api/http";

/**
 * The in-page certificate viewer.
 *
 * PDF.js is mocked at its MODULE BOUNDARY (`pdfjs-dist/legacy/build/pdf.mjs`,
 * the one specifier the storefront imports it by), and the bytes client at
 * `@/lib/api/coa`. What is pinned:
 *  - the product page pays nothing: PDF.js is not even imported until the
 *    dialog opens, and the trigger is a real new-tab link without JS;
 *  - the dialog is a real modal: named by the product, focus moves in and
 *    back to the trigger, Escape and the close button close it;
 *  - loading → one sized page per PDF page, drawn to canvas;
 *  - a failure offers a retry and the new-tab fallback, and a 404 offers only
 *    the fallback (retrying a missing file cannot help);
 *  - −/+/fit step through the zoom levels and redraw;
 *  - pages off screen are not drawn when IntersectionObserver exists.
 */

const pdfjs = vi.hoisted(() => ({
  imports: 0,
  getDocument: vi.fn(),
  GlobalWorkerOptions: { workerSrc: "" },
}));

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => {
  pdfjs.imports += 1;
  return { getDocument: pdfjs.getDocument, GlobalWorkerOptions: pdfjs.GlobalWorkerOptions };
});

const { fetchPdf } = vi.hoisted(() => ({
  fetchPdf: vi.fn<(fileUrl: string, signal?: AbortSignal) => Promise<Uint8Array>>(),
}));

vi.mock("@/lib/api/coa", () => ({ fetchCoaPdf: fetchPdf }));

import { CoaViewer } from "./coa-viewer-dialog";

const HREF = "https://api.test/v1/products/bpc-157/coa";
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);

interface FakeRenderTask {
  promise: Promise<void>;
  cancel: () => void;
}

interface FakePage {
  getViewport: (params: { scale: number }) => { width: number; height: number };
  render: Mock<(params: { canvas: HTMLCanvasElement; viewport: unknown }) => FakeRenderTask>;
}

let pages: FakePage[] = [];
let destroy: Mock<() => Promise<undefined>>;

function fakePage(): FakePage {
  return {
    getViewport: ({ scale }) => ({ width: 600 * scale, height: 800 * scale }),
    render: vi.fn<(params: { canvas: HTMLCanvasElement; viewport: unknown }) => FakeRenderTask>(
      () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
    ),
  };
}

function withPages(count: number): void {
  pages = Array.from({ length: count }, fakePage);
  destroy = vi.fn(async () => undefined);
  pdfjs.getDocument.mockImplementation(() => ({
    promise: Promise.resolve({
      numPages: count,
      getPage: async (n: number) => pages[n - 1],
    }),
    destroy,
  }));
}

function renderViewer(locale: "es" | "en" = "es") {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "es" ? esMessages : enMessages}>
      <main>
        <CoaViewer fileUrl="https://api.test/v1/products/bpc-157/coa/file" productName="BPC-157" href={HREF}>
          {locale === "es" ? esMessages.product.specs.coaLink : enMessages.product.specs.coaLink}
        </CoaViewer>
      </main>
    </NextIntlClientProvider>,
  );
}

const viewer = esMessages.product.specs.coaViewer;

function trigger(): HTMLElement {
  return screen.getByRole("link", { name: esMessages.product.specs.coaLink });
}

async function openViewer() {
  const user = userEvent.setup();
  await user.click(trigger());
  return user;
}

beforeEach(() => {
  pdfjs.getDocument.mockReset();
  fetchPdf.mockReset();
  fetchPdf.mockImplementation(async () => PDF);
  withPages(3);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("CoaViewer — the trigger", () => {
  // MUST STAY THE FIRST TEST IN THE FILE: the mock factory's import counter
  // only reads 0 before anything in this file has opened the viewer.
  it("is a real new-tab link to the stable 302, and PDF.js is NOT imported until it is used", async () => {
    renderViewer();

    const link = trigger();
    expect(link).toHaveAttribute("href", HREF);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("aria-haspopup", "dialog");
    expect(pdfjs.imports).toBe(0);
    expect(fetchPdf).not.toHaveBeenCalled();

    await openViewer();

    await waitFor(() => expect(pdfjs.imports).toBe(1));
    expect(fetchPdf).toHaveBeenCalledWith("https://api.test/v1/products/bpc-157/coa/file", expect.any(AbortSignal));
    expect(pdfjs.GlobalWorkerOptions.workerSrc).toContain("pdf.worker.min.mjs");
  });

  it("leaves a modified click (new tab) to the browser", () => {
    renderViewer();

    fireEvent.click(trigger(), { ctrlKey: true });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("CoaViewer — the dialog", () => {
  it("is a modal named for the product, and takes focus", async () => {
    renderViewer();
    await openViewer();

    const dialog = await screen.findByRole("dialog", {
      name: "Certificado de análisis — BPC-157",
    });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveFocus();
    // The page behind is inert while it is open, and scroll is locked.
    expect(screen.getByRole("main", { hidden: true }).closest("[inert]")).not.toBeNull();
    expect(document.body.style.overflow).toBe("hidden");
  });

  it("is named in English on /en", async () => {
    renderViewer("en");
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: enMessages.product.specs.coaLink }));

    expect(
      await screen.findByRole("dialog", { name: "Certificate of analysis — BPC-157" }),
    ).toBeInTheDocument();
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    renderViewer();
    const user = await openViewer();
    await screen.findByRole("dialog");

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
    expect(document.body.style.overflow).toBe("");
  });

  it("closes from its close button and destroys the loaded document", async () => {
    renderViewer();
    const user = await openViewer();
    await waitFor(() => expect(screen.getAllByTestId("coa-page")).toHaveLength(3));

    await user.click(screen.getByRole("button", { name: viewer.close }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
    expect(destroy).toHaveBeenCalled();
  });

  it("traps Tab inside the dialog", async () => {
    renderViewer();
    await openViewer();
    const dialog = await screen.findByRole("dialog");
    const close = within(dialog).getByRole("button", { name: viewer.close });
    const download = within(dialog).getByRole("link", { name: viewer.download });

    // Shift+Tab from the first control wraps to the last.
    close.focus();
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(close);

    download.focus();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});

describe("CoaViewer — loading and rendering", () => {
  it("shows a loading state, then one drawn page per PDF page", async () => {
    let release: (bytes: Uint8Array) => void = () => undefined;
    fetchPdf.mockImplementationOnce(
      () =>
        new Promise<Uint8Array>((resolve) => {
          release = resolve;
        }),
    );
    renderViewer();
    await openViewer();

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("status")).toHaveTextContent(viewer.loading);
    expect(within(dialog).queryAllByTestId("coa-page")).toHaveLength(0);

    await act(async () => {
      release(PDF);
    });

    await waitFor(() => expect(within(dialog).getAllByTestId("coa-page")).toHaveLength(3));
    await waitFor(() =>
      expect(
        within(dialog)
          .getAllByTestId("coa-page")
          .every((page) => page.dataset["rendered"] === "true"),
      ).toBe(true),
    );
    expect(within(dialog).queryByRole("status")).not.toBeInTheDocument();
    expect(within(dialog).getByTestId("coa-page-indicator")).toHaveTextContent("Página 1 de 3");
    expect(within(dialog).getByRole("img", { name: "Página 2 de 3" })).toBeInTheDocument();

    // The bytes went to PDF.js as data, with evaluation switched off.
    expect(pdfjs.getDocument).toHaveBeenCalledWith(
      expect.objectContaining({ data: PDF, isEvalSupported: false }),
    );
    for (const page of pages) expect(page.render).toHaveBeenCalledTimes(1);
    const [params] = pages[0]?.render.mock.calls[0] ?? [];
    expect(params?.canvas).toBeInstanceOf(HTMLCanvasElement);
  });

  it("draws only the pages near the viewport when IntersectionObserver exists", async () => {
    const observed: { target: Element; callback: IntersectionObserverCallback }[] = [];
    class FakeObserver {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element): void {
        observed.push({ target, callback: this.callback });
      }
      disconnect(): void {}
      unobserve(): void {}
      takeRecords(): IntersectionObserverEntry[] {
        return [];
      }
    }
    vi.stubGlobal("IntersectionObserver", FakeObserver);

    renderViewer();
    await openViewer();
    await waitFor(() => expect(screen.getAllByTestId("coa-page")).toHaveLength(3));
    expect(pages.every((page) => page.render.mock.calls.length === 0)).toBe(true);

    const first = observed.find((entry) => entry.target.getAttribute("data-page-number") === "1");
    act(() => {
      first?.callback(
        [{ isIntersecting: true, target: first.target } as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });

    await waitFor(() => expect(pages[0]?.render).toHaveBeenCalledTimes(1));
    expect(pages[1]?.render).not.toHaveBeenCalled();
    expect(pages[2]?.render).not.toHaveBeenCalled();
  });
});

describe("CoaViewer — failures", () => {
  it("offers a retry and the new-tab fallback, and the retry loads the document", async () => {
    fetchPdf.mockRejectedValueOnce(new ApiError(500, null));
    renderViewer();
    const user = await openViewer();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(viewer.error);
    expect(within(alert).getByRole("link", { name: viewer.openInNewTab })).toHaveAttribute(
      "href",
      HREF,
    );

    await user.click(within(alert).getByRole("button", { name: viewer.retry }));

    await waitFor(() => expect(screen.getAllByTestId("coa-page")).toHaveLength(3));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(fetchPdf).toHaveBeenCalledTimes(2);
  });

  it("fails into the same state when PDF.js cannot parse the file", async () => {
    pdfjs.getDocument.mockImplementationOnce(() => ({
      promise: Promise.reject(new Error("Invalid PDF structure")),
      destroy: vi.fn(async () => undefined),
    }));
    renderViewer();
    await openViewer();

    expect(await screen.findByRole("alert")).toHaveTextContent(viewer.error);
  });

  it("says the certificate is gone on a 404, with only the fallback link", async () => {
    fetchPdf.mockRejectedValueOnce(new ApiError(404, null));
    renderViewer();
    await openViewer();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(viewer.notFound);
    expect(within(alert).queryByRole("button", { name: viewer.retry })).not.toBeInTheDocument();
    expect(within(alert).getByRole("link", { name: viewer.openInNewTab })).toBeInTheDocument();
  });
});

describe("CoaViewer — zoom", () => {
  it("steps −/+ through the levels, redraws, and fit returns to 100 %", async () => {
    renderViewer();
    const user = await openViewer();
    await waitFor(() => expect(pages[0]?.render).toHaveBeenCalledTimes(1));

    const zoomIn = screen.getByRole("button", { name: viewer.zoomIn });
    const zoomOut = screen.getByRole("button", { name: viewer.zoomOut });
    const fit = screen.getByRole("button", { name: viewer.zoomFit });
    const level = screen.getByTestId("coa-zoom-level");

    expect(level).toHaveTextContent("Zoom 100 %");
    expect(fit).toBeDisabled();
    const sizeAtFit = screen.getAllByTestId("coa-page")[0]?.style.width;

    await user.click(zoomIn);
    expect(level).toHaveTextContent("Zoom 125 %");
    await waitFor(() => expect(pages[0]?.render).toHaveBeenCalledTimes(2));
    expect(screen.getAllByTestId("coa-page")[0]?.style.width).not.toBe(sizeAtFit);
    expect(fit).toBeEnabled();

    await user.click(zoomOut);
    await user.click(zoomOut);
    await user.click(zoomOut);
    expect(level).toHaveTextContent("Zoom 50 %");
    expect(zoomOut).toBeDisabled();

    await user.click(fit);
    expect(level).toHaveTextContent("Zoom 100 %");
    expect(screen.getAllByTestId("coa-page")[0]?.style.width).toBe(sizeAtFit);
  });

  it("disables zoom until the document is ready", async () => {
    fetchPdf.mockImplementationOnce(() => new Promise<Uint8Array>(() => undefined));
    renderViewer();
    await openViewer();
    await screen.findByRole("dialog");

    expect(screen.getByRole("button", { name: viewer.zoomIn })).toBeDisabled();
    expect(screen.getByRole("button", { name: viewer.zoomOut })).toBeDisabled();
  });

  it("zooms to 300 % at most", async () => {
    renderViewer();
    const user = await openViewer();
    await waitFor(() => expect(screen.getAllByTestId("coa-page")).toHaveLength(3));
    const zoomIn = screen.getByRole("button", { name: viewer.zoomIn });

    for (let i = 0; i < 4; i += 1) await user.click(zoomIn);

    expect(screen.getByTestId("coa-zoom-level")).toHaveTextContent("Zoom 300 %");
    expect(zoomIn).toBeDisabled();
  });
});

describe("CoaViewer — an image report", () => {
  it("shows the image itself, with the same controls, and never loads PDF.js", async () => {
    const IMAGE = "https://api.test/v1/certificates/11111111-1111-4111-8111-111111111111/file";
    render(
      <NextIntlClientProvider locale="es" messages={esMessages}>
        <CoaViewer fileUrl={IMAGE} kind="image" productName="GHK-Cu 50 mg" href={IMAGE}>
          Ampliar
        </CoaViewer>
      </NextIntlClientProvider>,
    );

    fireEvent.click(screen.getByRole("link", { name: "Ampliar" }));

    const dialog = await screen.findByRole("dialog");
    const image = within(dialog).getByRole("img");
    expect(image).toHaveAttribute("src", IMAGE);
    expect(within(dialog).getByTestId("coa-page-indicator")).toHaveTextContent("1");
    expect(fetchPdf).not.toHaveBeenCalled();
  });
});
