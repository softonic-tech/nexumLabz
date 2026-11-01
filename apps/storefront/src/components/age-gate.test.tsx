import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";

import { AGE_GATE_LANGUAGES, AgeGate } from "@/components/age-gate";
import esMessages from "../../messages/es.json";

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
  usePathname: () => "/",
  useRouter: () => ({ replace }),
}));

const STORAGE_KEY = "nexum_age_gate_ok_v3";

/**
 * jsdom here has no usable `window.localStorage` (a genuine environment gap,
 * confirmed directly), so a minimal in-memory `Storage` shim is installed the
 * same way other tests shim missing jsdom globals.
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
 * Setting `location.href` directly, exactly as the gate's exit control does,
 * hits jsdom's "Not implemented: navigation" wall — replacing the object with
 * a writable, inert `href` makes the assignment observable instead of noisy.
 */
beforeEach(() => {
  installLocalStorageShim();
  replace.mockReset();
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

  it("asks again after the redesign — an answer to the OLD gate does not count", async () => {
    // The gate is now where the language is chosen, so every browser sees it once more.
    window.localStorage.setItem("nexum_age_gate_ok_v2", "1");
    renderGate();

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("blocks a first visit with a labelled modal dialog and takes focus", async () => {
    renderGate();

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAccessibleName("Antes de entrar");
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
});

describe("<AgeGate /> — language as flag tiles, not a dropdown", () => {
  it("offers the four languages in the client's order, as radios, with no select box", async () => {
    renderGate();
    const dialog = await screen.findByRole("dialog");

    expect(within(dialog).queryByRole("combobox")).not.toBeInTheDocument();
    const group = within(dialog).getByRole("radiogroup", { name: "Selecciona el idioma" });
    expect(within(group).getAllByRole("radio").map((radio) => radio.textContent)).toEqual([
      "Français",
      "Dutch",
      "English",
      "Español",
    ]);
    expect(AGE_GATE_LANGUAGES).toEqual(["fr", "nl", "en", "es"]);
  });

  it("preselects the language of the page the visitor is on", async () => {
    renderGate();
    await screen.findByRole("dialog");

    expect(screen.getByRole("radio", { name: "Español" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "English" })).toHaveAttribute("aria-checked", "false");
  });

  it("switches its own copy live to the tile that was picked", async () => {
    const user = userEvent.setup();
    renderGate();
    await screen.findByRole("dialog");

    await user.click(screen.getByRole("radio", { name: "English" }));

    expect(screen.getByRole("dialog")).toHaveAccessibleName("Before you enter");
    expect(screen.getByRole("radio", { name: "English" })).toHaveAttribute("aria-checked", "true");
  });

  it("moves between tiles with the arrow keys", async () => {
    renderGate();
    await screen.findByRole("dialog");

    const spanish = screen.getByRole("radio", { name: "Español" });
    spanish.focus();
    fireEvent.keyDown(spanish, { key: "ArrowRight" });

    // Español is last, so ArrowRight wraps to the first tile.
    const french = screen.getByRole("radio", { name: "Français" });
    expect(french).toHaveAttribute("aria-checked", "true");
    expect(document.activeElement).toBe(french);
  });
});

describe("<AgeGate /> — the 18+ answer", () => {
  it("keeps Enter disabled until the visitor says they are 18 or older", async () => {
    const user = userEvent.setup();
    renderGate();
    await screen.findByRole("dialog");

    const enter = screen.getByRole("button", { name: "Entrar en la tienda" });
    expect(enter).toBeDisabled();

    await user.click(screen.getByRole("radio", { name: "Sí" }));

    expect(enter).toBeEnabled();
  });

  it("answers 'No' with an explanation and a way out, never with entry", async () => {
    const user = userEvent.setup();
    renderGate();
    await screen.findByRole("dialog");

    await user.click(screen.getByRole("radio", { name: "No" }));

    expect(screen.getByRole("alert")).toHaveTextContent("debes tener 18 años o más");
    expect(screen.getByRole("button", { name: "Entrar en la tienda" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Salir de la web" }));

    expect(window.location.href).toBe("https://www.google.com");
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("persists acceptance, announces it, and lets the page through", async () => {
    const user = userEvent.setup();
    const announced = vi.fn();
    window.addEventListener("nexum:age-accepted", announced);
    renderGate();
    await screen.findByRole("dialog");

    await user.click(screen.getByRole("radio", { name: "Sí" }));
    await user.click(screen.getByRole("button", { name: "Entrar en la tienda" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe("1");
    expect(announced).toHaveBeenCalledTimes(1);
    // Spanish was already the page's language: no navigation needed.
    expect(replace).not.toHaveBeenCalled();
    window.removeEventListener("nexum:age-accepted", announced);

    // The SAME browser, on its next visit, sees nothing at all.
    renderGate();
    expect(screen.queryAllByRole("dialog")).toHaveLength(0);
  });

  it("takes the visitor to the language they picked", async () => {
    const user = userEvent.setup();
    renderGate();
    await screen.findByRole("dialog");

    await user.click(screen.getByRole("radio", { name: "Dutch" }));
    await user.click(screen.getByRole("radio", { name: "Ja" }));
    await user.click(screen.getByRole("button", { name: "Naar de winkel" }));

    expect(replace).toHaveBeenCalledWith("/", { locale: "nl" });
  });
});

describe("<AgeGate /> — terms and focus", () => {
  it("links to the real Terms page", async () => {
    renderGate();
    const dialog = await screen.findByRole("dialog");

    expect(within(dialog).getByRole("link", { name: "Términos y condiciones" })).toHaveAttribute(
      "href",
      "/terms",
    );
  });

  it("TRAPS the tab cycle inside the card", async () => {
    renderGate();
    const dialog = await screen.findByRole("dialog");

    // Enter is disabled until the age is answered, so the Terms link is the
    // last stop and the checked language tile the first.
    const firstStop = within(dialog).getByRole("radio", { name: "Español" });
    const lastStop = within(dialog).getByRole("link", { name: "Términos y condiciones" });

    lastStop.focus();
    fireEvent.keyDown(lastStop, { key: "Tab" });
    expect(document.activeElement).toBe(firstStop);

    firstStop.focus();
    fireEvent.keyDown(firstStop, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(lastStop);
  });
});
