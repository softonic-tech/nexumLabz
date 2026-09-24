import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  TurnstileWidget,
  UNCONFIGURED_TURNSTILE_TOKEN,
  readTurnstileToken,
} from "@/components/turnstile-widget";

/**
 * The storefront's BINDING of `@nexum/ui`'s Turnstile widget: that it reads
 * NEXT_PUBLIC_TURNSTILE_SITE_KEY and keeps the storefront's appearance. The
 * widget's own behaviour (explicit render, remount after a soft navigation,
 * StrictMode balance, script retry, reset) is tested once, in libs/ui.
 */

interface RenderOptions {
  readonly sitekey: string;
  readonly theme?: string;
  readonly appearance?: string;
}

function installFakeTurnstile() {
  const render = vi.fn<(container: HTMLElement, options: RenderOptions) => string>(
    () => "widget-1",
  );
  Object.defineProperty(window, "turnstile", {
    value: { render, remove: vi.fn(), reset: vi.fn() },
    configurable: true,
    writable: true,
  });
  return render;
}

function formWithToken(value: string): HTMLFormElement {
  const form = document.createElement("form");
  const input = document.createElement("input");
  input.name = "cf-turnstile-response";
  input.value = value;
  form.appendChild(input);
  return form;
}

describe("storefront Turnstile binding", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
  });
  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(window, "turnstile");
    // Restored rather than left: `process.env` is shared across the files a
    // vitest worker runs, so a leaked site key would change another suite.
    vi.unstubAllEnvs();
  });

  it("renders nothing when NEXT_PUBLIC_TURNSTILE_SITE_KEY is blank", () => {
    const { container } = render(<TurnstileWidget />);
    expect(container.querySelector('[data-testid="turnstile-widget"]')).toBeNull();
  });

  it("renders with the configured site key and the light theme", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "0x-site");
    const renderSpy = installFakeTurnstile();
    const { container } = render(<TurnstileWidget />);

    await waitFor(() => expect(renderSpy).toHaveBeenCalledTimes(1));
    expect(renderSpy.mock.calls[0]?.[0]).toBe(
      container.querySelector('[data-testid="turnstile-widget"]'),
    );
    expect(renderSpy.mock.calls[0]?.[1]).toMatchObject({ sitekey: "0x-site", theme: "light" });
    // The storefront shows the widget; interaction-only is the dashboard's choice.
    expect(renderSpy.mock.calls[0]?.[1]).not.toHaveProperty("appearance");
  });

  it("readTurnstileToken returns the placeholder when the site key is blank", () => {
    expect(readTurnstileToken(formWithToken("solved"))).toBe(UNCONFIGURED_TURNSTILE_TOKEN);
  });

  it("readTurnstileToken reads the token, or refuses with null, when configured", () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "0x-site");
    expect(readTurnstileToken(formWithToken("solved"))).toBe("solved");
    expect(readTurnstileToken(formWithToken(""))).toBeNull();
  });
});
