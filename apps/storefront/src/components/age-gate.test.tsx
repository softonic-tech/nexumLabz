import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";

import { AgeGate } from "@/components/age-gate";
import esMessages from "../../messages/es.json";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
  usePathname: () => "/",
  useRouter: () => ({ replace: vi.fn() }),
}));

const STORAGE_KEY = "nexum_age_gate_ok_v2";

/**
 * jsdom implements neither `URL.createObjectURL` nor (in this Node/jsdom
 * combination) `window.localStorage` — the latter is a genuine environment
 * gap, not a stub with a `SecurityError`: `window.localStorage` is plainly
 * `undefined` here, confirmed directly, and nothing else in this repo has
 * tested `localStorage` before to have caught it. A minimal in-memory
 * `Storage` shim, installed the same way `product-editor.test.tsx` shims
 * `URL.createObjectURL`, is the established fix for a missing jsdom global —
 * not something to fight the framework over.
 */
function installLocalStorageShim(): void {
  const store = new Map<string, string>();
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    },
  });
}

function renderGate() {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <button type="button">page control</button>
      <AgeGate />
    </NextIntlClientProvider>,
  );
}

/**
 * Setting `location.href` directly, exactly as `AgeGate`'s "Salir" button
 * does, hits the same jsdom "Not implemented: navigation" wall `.assign` does
 * — see `checkout-form.test.tsx`'s own note. Replacing the whole object with a
 * writable, inert `href` is the only way to make the assignment observable
 * instead of noisy.
 */
beforeEach(() => {
  installLocalStorageShim();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...window.location, href: "https://storefront.test/" },
  });
});

afterEach(() => {
  window.localStorage.clear();
});

describe("<AgeGate />", () => {
  it("shows nothing once this browser has already passed the gate", () => {
    window.localStorage.setItem(STORAGE_KEY, "1");
    renderGate();

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("blocks a first visit with a labelled modal dialog and takes focus", async () => {
    renderGate();

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAccessibleName("Debes tener 18 años o más para entrar");
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("hides the rest of the page from assistive technology while open", async () => {
    renderGate();
    await screen.findByRole("dialog");

    expect(screen.queryByRole("button", { name: "page control" })).not.toBeInTheDocument();
  });

  it("does NOT close on Escape — a mandatory gate has no dismiss path", async () => {
    renderGate();
    await screen.findByRole("dialog");

    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("TRAPS the tab cycle inside the panel", async () => {
    renderGate();
    const dialog = await screen.findByRole("dialog");

    const link = within(dialog).getByRole("link", { name: "Términos y condiciones" });
    const exit = within(dialog).getByRole("button", { name: "Salir" });

    // Last stop wraps to first, and first stop wraps back to last.
    exit.focus();
    fireEvent.keyDown(exit, { key: "Tab" });
    expect(document.activeElement).toBe(link);

    link.focus();
    fireEvent.keyDown(link, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(exit);
  });

  it("persists acceptance and lets the page through once 'Entrar' is pressed", async () => {
    const user = userEvent.setup();
    renderGate();
    await screen.findByRole("dialog");

    await user.selectOptions(screen.getByRole("combobox"), "es");
    await user.click(screen.getByRole("button", { name: /Entrar/ }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe("1");

    // The SAME browser, on its next visit, sees nothing at all.
    renderGate();
    expect(screen.queryAllByRole("dialog")).toHaveLength(0);
  });

  it("links to the real Terms page, the site's actual eligibility copy", async () => {
    renderGate();
    const dialog = await screen.findByRole("dialog");

    expect(within(dialog).getByRole("link", { name: "Términos y condiciones" })).toHaveAttribute(
      "href",
      "/terms",
    );
  });

  it("sends a decline OFF this site, not just closing the dialog", async () => {
    const user = userEvent.setup();
    renderGate();
    await screen.findByRole("dialog");

    await user.click(screen.getByRole("button", { name: "Salir" }));

    expect(window.location.href).toBe("https://www.google.com");
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});
