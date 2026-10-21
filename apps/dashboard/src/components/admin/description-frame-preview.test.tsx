import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { DESCRIPTION_MESSAGE_SOURCE } from "@nexum/rich-text";

import {
  DESCRIPTION_PREVIEW_MIN_HEIGHT,
  DescriptionFramePreview,
} from "./description-frame-preview";

const LABEL = "Vista previa";

function frame(): HTMLIFrameElement {
  const region = screen.getByRole("region", { name: LABEL });
  const element = region.querySelector("iframe");
  if (element === null) throw new Error("no iframe rendered");
  return element;
}

/** The frame id the component baked into its srcdoc runtime. */
function frameIdOf(element: HTMLIFrameElement): string {
  const match = /ID="([a-z0-9-]+)"/.exec(element.getAttribute("srcdoc") ?? "");
  if (match?.[1] === undefined) throw new Error("no frame id in srcdoc");
  return match[1];
}

function post(data: unknown, source: MessageEventSource | null) {
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data, source }));
  });
}

describe("<DescriptionFramePreview />", () => {
  it("renders the description in a sandboxed srcdoc frame WITHOUT allow-same-origin", () => {
    render(
      <DescriptionFramePreview
        html={'<style>p{color:red}</style><p onclick="x()">Perfil</p>'}
        lang="es"
        label={LABEL}
      />,
    );

    const element = frame();
    const sandbox = element.getAttribute("sandbox") ?? "";
    expect(sandbox.split(/\s+/).sort()).toEqual(
      ["allow-popups", "allow-popups-to-escape-sandbox", "allow-scripts"].sort(),
    );
    expect(sandbox).not.toContain("allow-same-origin");
    expect(element).toHaveAttribute("title", LABEL);

    // Verbatim: full HTML, not sanitised.
    const srcdoc = element.getAttribute("srcdoc") ?? "";
    expect(srcdoc).toContain('<style>p{color:red}</style><p onclick="x()">Perfil</p>');
    expect(srcdoc).toContain('<html lang="es">');
    expect(element.style.height).toBe(`${DESCRIPTION_PREVIEW_MIN_HEIGHT}px`);
  });

  it("resizes on a height message from its own frame and ignores a wrong frameId", () => {
    render(<DescriptionFramePreview html="<p>Perfil</p>" lang="es" label={LABEL} />);
    const element = frame();
    const frameId = frameIdOf(element);

    post(
      { source: DESCRIPTION_MESSAGE_SOURCE, frameId: "someone-else", type: "height", height: 900 },
      element.contentWindow,
    );
    expect(element.style.height).toBe(`${DESCRIPTION_PREVIEW_MIN_HEIGHT}px`);

    post(
      { source: DESCRIPTION_MESSAGE_SOURCE, frameId, type: "height", height: 640 },
      element.contentWindow,
    );
    expect(element.style.height).toBe("640px");
  });

  it("ignores a correctly shaped message that did not come from its frame", () => {
    render(<DescriptionFramePreview html="<p>Perfil</p>" lang="es" label={LABEL} />);
    const element = frame();

    post(
      { source: DESCRIPTION_MESSAGE_SOURCE, frameId: frameIdOf(element), type: "height", height: 640 },
      window,
    );
    expect(element.style.height).toBe(`${DESCRIPTION_PREVIEW_MIN_HEIGHT}px`);
  });

  it("never shrinks below the minimum height", () => {
    render(<DescriptionFramePreview html="<p>Perfil</p>" lang="es" label={LABEL} />);
    const element = frame();

    post(
      { source: DESCRIPTION_MESSAGE_SOURCE, frameId: frameIdOf(element), type: "height", height: 4 },
      element.contentWindow,
    );
    expect(element.style.height).toBe(`${DESCRIPTION_PREVIEW_MIN_HEIGHT}px`);
  });

  it("opens a validated video message's embed URL in a new tab", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(<DescriptionFramePreview html="<p>Perfil</p>" lang="es" label={LABEL} />);
    const element = frame();

    post(
      {
        source: DESCRIPTION_MESSAGE_SOURCE,
        frameId: frameIdOf(element),
        type: "video",
        provider: "youtube",
        videoId: "dQw4w9WgXcQ",
      },
      element.contentWindow,
    );

    expect(open).toHaveBeenCalledWith(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0",
      "_blank",
      "noopener,noreferrer",
    );
    open.mockRestore();
  });

  describe("while typing", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("debounces rebuilding the srcdoc instead of reloading per keystroke", () => {
      const { rerender } = render(
        <DescriptionFramePreview html="<p>A</p>" lang="es" label={LABEL} />,
      );
      expect(frame().getAttribute("srcdoc")).toContain("<p>A</p>");

      rerender(<DescriptionFramePreview html="<p>AB</p>" lang="es" label={LABEL} />);
      act(() => {
        vi.advanceTimersByTime(100);
      });
      rerender(<DescriptionFramePreview html="<p>ABC</p>" lang="es" label={LABEL} />);
      act(() => {
        vi.advanceTimersByTime(200);
      });
      // 300 ms since the first edit, but only 200 since the last: still old.
      expect(frame().getAttribute("srcdoc")).toContain("<p>A</p>");

      act(() => {
        vi.advanceTimersByTime(100);
      });
      const srcdoc = frame().getAttribute("srcdoc") ?? "";
      expect(srcdoc).toContain("<p>ABC</p>");
      expect(srcdoc).not.toContain("<p>AB</p>");
    });
  });
});
