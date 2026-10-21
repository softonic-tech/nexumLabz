import { act, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";

import esMessages from "../../messages/es.json";
import { ProductDescriptionFrame } from "./product-description-frame";

function renderFrame() {
  const result = render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <ProductDescriptionFrame html="<p>x</p>" lang="es" />
    </NextIntlClientProvider>,
  );
  const frame = result.container.querySelector("iframe") as HTMLIFrameElement;
  const frameId = /"(desc-[a-z0-9-]+)"/.exec(frame.getAttribute("srcdoc") ?? "")?.[1] ?? "";
  return { frame, frameId };
}

function message(source: MessageEventSource | null, data: unknown) {
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data, source }));
  });
}

describe("<ProductDescriptionFrame />", () => {
  it("grows to the height its own document reports", () => {
    const { frame, frameId } = renderFrame();

    message(frame.contentWindow, { source: "nexum-description", frameId, type: "height", height: 1234 });

    expect(frame.style.height).toBe("1234px");
  });

  it("ignores messages from any other window or frame id", () => {
    const { frame, frameId } = renderFrame();

    message(window, { source: "nexum-description", frameId, type: "height", height: 999 });
    message(frame.contentWindow, { source: "nexum-description", frameId: "desc-other", type: "height", height: 999 });

    expect(frame.style.height).toBe("480px");
  });

  it("opens a validated YouTube video in a lightbox on the shop's page", () => {
    const { frame, frameId } = renderFrame();

    message(frame.contentWindow, { source: "nexum-description", frameId, type: "video", provider: "youtube", videoId: "dQw4w9WgXcQ" });

    const dialog = screen.getByRole("dialog", { name: "Vídeo" });
    expect(dialog.querySelector("iframe")).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0");
  });
});
