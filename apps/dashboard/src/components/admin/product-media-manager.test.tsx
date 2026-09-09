import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";

import { ProductMediaManager, type ProductMediaItem } from "./product-media-manager";
import esMessages from "../../../messages/es.json";

const refresh = vi.fn();
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

/**
 * The upload is a THREE-STEP dance across two hosts — presign here, PUT to
 * storage, record here — and the ordering is the part that goes silently wrong:
 * attaching before the bytes land produces a product row pointing at a 404.
 */

const IMAGE = { width: 800, height: 600 };

/**
 * jsdom does not decode images, so `naturalWidth` is 0 and `onload` never fires.
 * Stubbing the constructor is what lets the measure step be exercised at all —
 * without it every test would hit the "not an image" branch.
 */
function stubImageDecoding(succeeds = true): void {
  vi.stubGlobal(
    "Image",
    class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = IMAGE.width;
      naturalHeight = IMAGE.height;
      set src(_value: string) {
        queueMicrotask(() => (succeeds ? this.onload?.() : this.onerror?.()));
      }
    },
  );
  vi.stubGlobal("URL", { ...URL, createObjectURL: () => "blob:x", revokeObjectURL: () => undefined });
}

function renderManager(overrides: Partial<Parameters<typeof ProductMediaManager>[0]> = {}) {
  const onRequestUpload = vi.fn().mockResolvedValue({
    ok: true,
    data: { uploadUrl: "https://storage.test/signed", objectKey: "products/p1/a.png", publicUrl: "https://cdn.test/a.png" },
  });
  const onAttach = vi.fn().mockResolvedValue({ ok: true, data: { id: "p1" } });
  const onRemove = vi.fn().mockResolvedValue({ ok: true, data: { id: "p1" } });

  render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <ProductMediaManager
        productId="p1"
        media={[]}
        onRequestUpload={onRequestUpload}
        onAttach={onAttach}
        onRemove={onRemove}
        {...overrides}
      />
    </NextIntlClientProvider>,
  );

  return { onRequestUpload, onAttach, onRemove };
}

/**
 * Found by its LABEL, not by a test id. The input is `sr-only` inside the
 * dropzone label, and if that association ever broke the control would be
 * mouse-only — so this query failing is a real accessibility regression, not a
 * brittle selector.
 */
async function pick(file: File): Promise<void> {
  const input = screen.getByLabelText(/Arrastra una imagen/);
  await userEvent.upload(input, file);
}

const png = (bytes = 1024) => new File([new Uint8Array(bytes)], "tub.png", { type: "image/png" });

describe("<ProductMediaManager />", () => {
  beforeEach(() => {
    refresh.mockReset();
    stubImageDecoding();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 200 })));
  });

  afterEach(() => vi.unstubAllGlobals());

  it("PUTs the file straight to storage, not through this app", async () => {
    renderManager();
    await pick(png());

    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0] as [string, RequestInit];
    // The signed URL, and no Authorization header — the URL carries its own
    // authority and the admin bearer must never reach the browser.
    expect(url).toBe("https://storage.test/signed");
    expect(init.method).toBe("PUT");
    expect(new Headers(init.headers).get("authorization")).toBeNull();
  });

  it("attaches only AFTER the bytes are stored", async () => {
    const { onAttach } = renderManager();
    await pick(png());

    await waitFor(() => expect(onAttach).toHaveBeenCalled());
    const uploadOrder = vi.mocked(globalThis.fetch).mock.invocationCallOrder[0] ?? 0;
    const attachOrder = onAttach.mock.invocationCallOrder[0] ?? 0;
    // Attaching first would record a URL that 404s until the PUT lands.
    expect(uploadOrder).toBeLessThan(attachOrder);
  });

  it("sends the measured dimensions, which the API requires", async () => {
    const { onAttach } = renderManager();
    await pick(png());

    await waitFor(() => expect(onAttach).toHaveBeenCalled());
    expect(onAttach.mock.calls[0]?.[1]).toMatchObject(IMAGE);
  });

  it("appends rather than displacing the primary image", async () => {
    const existing: ProductMediaItem[] = [
      { id: "m1", url: "https://cdn.test/1.png", alt: {}, width: 10, height: 10, sortOrder: 0 },
      { id: "m2", url: "https://cdn.test/2.png", alt: {}, width: 10, height: 10, sortOrder: 1 },
    ];
    const { onAttach } = renderManager({ media: existing });
    await pick(png());

    await waitFor(() => expect(onAttach).toHaveBeenCalled());
    // The storefront shows the LOWEST sortOrder, so a new upload must not
    // silently become the product's main image.
    expect(onAttach.mock.calls[0]?.[1]).toMatchObject({ sortOrder: 2 });
  });

  it("does NOT upload a file the browser cannot decode", async () => {
    stubImageDecoding(false);
    const { onRequestUpload } = renderManager();
    await pick(new File(["not an image"], "evil.png", { type: "image/png" }));

    // Refused before a URL is even requested: a MIME type is a claim, not proof.
    await screen.findByRole("alert");
    expect(onRequestUpload).not.toHaveBeenCalled();
  });

  it("does NOT upload a file over the size limit", async () => {
    const { onRequestUpload } = renderManager();
    await pick(png(16 * 1024 * 1024));

    expect(await screen.findByRole("alert")).toHaveTextContent("15 MB");
    expect(onRequestUpload).not.toHaveBeenCalled();
  });

  it("does not attach when the storage PUT fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 403 })));
    const { onAttach } = renderManager();
    await pick(png());

    await screen.findByRole("alert");
    // Recording a URL for bytes that never arrived is the one outcome worth
    // preventing here.
    expect(onAttach).not.toHaveBeenCalled();
  });

  it("shows a translated failure, never a server message", async () => {
    const { onAttach } = renderManager({
      onRequestUpload: vi.fn().mockResolvedValue({
        ok: false,
        code: "FORBIDDEN",
        reason: null,
        message: "S3 credentials rejected",
      }),
    });
    await pick(png());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("No hemos podido preparar la subida.");
    expect(alert).not.toHaveTextContent("S3 credentials");
    expect(onAttach).not.toHaveBeenCalled();
  });

  it("refreshes from the server so the new image appears", async () => {
    renderManager();
    await pick(png());

    // The page is server-rendered; without this the upload would not show.
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
});
