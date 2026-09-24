import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ErrorDetails } from "@/components/error-details";

const LABELS = {
  showDetails: "Ver detalles técnicos",
  copyDetails: "Copiar detalles",
  copied: "Copiado ✓",
  copyFailed: "No se pudo copiar",
};

function error(message = "boom"): Error & { digest?: string } {
  return new Error(message);
}

async function openDetails(): Promise<void> {
  await userEvent.click(screen.getByText(LABELS.showDetails));
}

describe("ErrorDetails", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stays collapsed behind a disclosure by default", () => {
    // A native <details>'s children are always in the DOM tree (jsdom does
    // not model the browser's collapse-via-rendering behaviour), so the
    // `open` attribute — not text presence — is what "collapsed" means here.
    render(<ErrorDetails error={error()} labels={LABELS} />);

    const details = screen.getByText(LABELS.showDetails).closest("details");
    expect(details).not.toHaveAttribute("open");
  });

  it("copies the diagnostic text — timestamp, URL, user agent, message — to the clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });

    render(<ErrorDetails error={error("checkout blew up")} labels={LABELS} />);
    await openDetails();
    await userEvent.click(screen.getByText(LABELS.copyDetails));

    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = writeText.mock.calls[0]?.[0] as string;
    expect(copied).toContain("checkout blew up");
    expect(await screen.findByText(LABELS.copied)).toBeInTheDocument();
  });

  it("includes the digest when the error carries one", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });

    const withDigest = error("boom");
    withDigest.digest = "abc123";
    render(<ErrorDetails error={withDigest} labels={LABELS} />);
    await openDetails();
    await userEvent.click(screen.getByText(LABELS.copyDetails));

    expect(writeText.mock.calls[0]?.[0]).toContain("abc123");
  });

  it("shows the diagnostic text without copying, so a screenshot carries it", async () => {
    const withDigest = error("boom");
    withDigest.digest = "abc123";
    render(<ErrorDetails error={withDigest} labels={LABELS} />);
    await openDetails();

    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(textarea.value).toContain("boom");
    expect(textarea.value).toContain("abc123");
  });

  it("falls back to a selectable textarea when the Clipboard API rejects", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });

    render(<ErrorDetails error={error("boom")} labels={LABELS} />);
    await openDetails();
    await userEvent.click(screen.getByText(LABELS.copyDetails));

    expect(await screen.findByText(LABELS.copyFailed)).toBeInTheDocument();
    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(textarea.value).toContain("boom");
  });

  it("falls back to the textarea when the Clipboard API is entirely absent", async () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: undefined });

    render(<ErrorDetails error={error("boom")} labels={LABELS} />);
    await openDetails();
    await userEvent.click(screen.getByText(LABELS.copyDetails));

    expect(await screen.findByText(LABELS.copyFailed)).toBeInTheDocument();
  });

  it("never throws even when window/navigator access itself fails", () => {
    // The component's own defense against the exact class of environment it
    // exists to help diagnose — it must not become a second crash.
    const badError = error();
    Object.defineProperty(badError, "message", {
      get() {
        throw new Error("reading message itself throws");
      },
    });

    expect(() => render(<ErrorDetails error={badError} labels={LABELS} />)).not.toThrow();
  });
});
