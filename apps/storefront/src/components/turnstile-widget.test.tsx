import { cleanup, render, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  UNCONFIGURED_TURNSTILE_TOKEN,
  readTurnstileToken,
} from "@/components/turnstile-widget";

/**
 * A stand-in for Cloudflare's `window.turnstile`, recording every call.
 *
 * `render` returns a fresh widget id per call and, like the real api.js, injects
 * the hidden `cf-turnstile-response` input into the container — that input is
 * what every consuming form reads through `FormData` / `readTurnstileToken`.
 */
interface RenderCall {
  readonly container: HTMLElement;
  readonly options: {
    readonly sitekey: string;
    readonly callback?: (token: string) => void;
    readonly "expired-callback"?: () => void;
    readonly "error-callback"?: (code: string) => void;
  };
  readonly id: string;
}

function installFakeTurnstile() {
  const renders: RenderCall[] = [];
  const removed: string[] = [];
  const resets: (string | undefined)[] = [];
  const api = {
    render: vi.fn((container: HTMLElement, options: RenderCall["options"]) => {
      const id = `widget-${renders.length + 1}`;
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = "cf-turnstile-response";
      input.value = "";
      container.appendChild(input);
      renders.push({ container, options, id });
      return id;
    }),
    remove: vi.fn((id: string) => {
      removed.push(id);
    }),
    reset: vi.fn((id?: string) => {
      resets.push(id);
    }),
  };
  Object.defineProperty(window, "turnstile", {
    value: api,
    configurable: true,
    writable: true,
  });
  return { api, renders, removed, resets };
}

function uninstallFakeTurnstile() {
  Reflect.deleteProperty(window, "turnstile");
}

function turnstileScripts(): HTMLScriptElement[] {
  return Array.from(
    document.querySelectorAll<HTMLScriptElement>(
      'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]',
    ),
  );
}

/** Simulates the browser finishing the download of Cloudflare's api.js. */
function finishScriptLoad(): ReturnType<typeof installFakeTurnstile> {
  const fake = installFakeTurnstile();
  const [script] = turnstileScripts();
  if (script === undefined) {
    throw new Error("no turnstile script was injected");
  }
  script.dispatchEvent(new Event("load"));
  return fake;
}

/**
 * The loader keeps a module-level promise (one script per page), so every test
 * gets a FRESH copy of the module rather than one another test already loaded.
 */
async function freshModule() {
  vi.resetModules();
  return import("@/components/turnstile-widget");
}

describe("TurnstileWidget", () => {
  const original = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    uninstallFakeTurnstile();
    for (const script of turnstileScripts()) {
      script.remove();
    }
  });
  afterEach(() => {
    cleanup();
    uninstallFakeTurnstile();
    if (original === undefined) {
      delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    } else {
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = original;
    }
  });

  it("renders nothing and loads no script when no site key is configured", async () => {
    const { TurnstileWidget } = await freshModule();
    const { container } = render(<TurnstileWidget />);
    expect(container.querySelector('[data-testid="turnstile-widget"]')).toBeNull();
    expect(turnstileScripts()).toHaveLength(0);
  });

  it("loads the EXPLICIT-render script, not the implicit one", async () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x-site";
    const { TurnstileWidget } = await freshModule();
    render(<TurnstileWidget />);
    const scripts = turnstileScripts();
    expect(scripts).toHaveLength(1);
    expect(scripts[0]?.src).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
    );
  });

  it("renders the widget once into its own container, with the site key", async () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x-site";
    const { TurnstileWidget } = await freshModule();
    const { container } = render(<TurnstileWidget />);
    const fake = finishScriptLoad();

    await waitFor(() => expect(fake.api.render).toHaveBeenCalledTimes(1));
    const target = container.querySelector('[data-testid="turnstile-widget"]');
    expect(fake.renders[0]?.container).toBe(target);
    expect(fake.renders[0]?.options.sitekey).toBe("0x-site");
    // Explicit rendering still injects the hidden input the forms read.
    expect(container.querySelector('input[name="cf-turnstile-response"]')).not.toBeNull();
  });

  it("removes the widget on unmount", async () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x-site";
    const { TurnstileWidget } = await freshModule();
    const { unmount } = render(<TurnstileWidget />);
    const fake = finishScriptLoad();
    await waitFor(() => expect(fake.api.render).toHaveBeenCalledTimes(1));

    unmount();
    expect(fake.removed).toEqual(["widget-1"]);
  });

  it("renders AGAIN after a remount, as on a client-side navigation", async () => {
    // THE BUG THIS FILE EXISTS FOR. Implicit rendering scanned for
    // `.cf-turnstile` once, when api.js first loaded; a form reached by a soft
    // navigation mounted after that scan and never got a widget or a token.
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x-site";
    const { TurnstileWidget } = await freshModule();
    const first = render(<TurnstileWidget />);
    const fake = finishScriptLoad();
    await waitFor(() => expect(fake.api.render).toHaveBeenCalledTimes(1));
    first.unmount();

    const second = render(<TurnstileWidget />);
    await waitFor(() => expect(fake.api.render).toHaveBeenCalledTimes(2));
    expect(fake.renders[1]?.container).toBe(
      second.container.querySelector('[data-testid="turnstile-widget"]'),
    );
    expect(turnstileScripts()).toHaveLength(1);
  });

  it("loads the script only once for two widgets on one page", async () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x-site";
    const { TurnstileWidget } = await freshModule();
    render(
      <>
        <TurnstileWidget />
        <TurnstileWidget />
      </>,
    );
    expect(turnstileScripts()).toHaveLength(1);
    const fake = finishScriptLoad();
    await waitFor(() => expect(fake.api.render).toHaveBeenCalledTimes(2));
    expect(fake.renders[0]?.container).not.toBe(fake.renders[1]?.container);
  });

  it("renders straight away when api.js is already on the page", async () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x-site";
    const fake = installFakeTurnstile();
    const { TurnstileWidget } = await freshModule();
    render(<TurnstileWidget />);
    await waitFor(() => expect(fake.api.render).toHaveBeenCalledTimes(1));
    expect(turnstileScripts()).toHaveLength(0);
  });

  it("keeps render and remove balanced under StrictMode's double mount", async () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x-site";
    const fake = installFakeTurnstile();
    const { TurnstileWidget } = await freshModule();
    const { unmount } = render(
      <StrictMode>
        <TurnstileWidget />
      </StrictMode>,
    );
    await waitFor(() => expect(fake.api.render).toHaveBeenCalled());
    // Settle any stray microtasks, then check exactly ONE widget is live.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.api.render.mock.calls.length - fake.removed.length).toBe(1);

    unmount();
    expect(fake.api.render.mock.calls.length).toBe(fake.removed.length);
  });

  it("hands the solved token to the consumer's callback", async () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x-site";
    const fake = installFakeTurnstile();
    const { TurnstileWidget } = await freshModule();
    const onVerify = vi.fn();
    render(<TurnstileWidget onVerify={onVerify} />);
    await waitFor(() => expect(fake.api.render).toHaveBeenCalledTimes(1));

    fake.renders[0]?.options.callback?.("tok-1");
    expect(onVerify).toHaveBeenCalledWith("tok-1");
  });

  it("reports expiry to the consumer", async () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x-site";
    const fake = installFakeTurnstile();
    const { TurnstileWidget } = await freshModule();
    const onExpire = vi.fn();
    render(<TurnstileWidget onExpire={onExpire} />);
    await waitFor(() => expect(fake.api.render).toHaveBeenCalledTimes(1));

    fake.renders[0]?.options["expired-callback"]?.();
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it("uses the LATEST callback without re-rendering the widget", async () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x-site";
    const fake = installFakeTurnstile();
    const { TurnstileWidget } = await freshModule();
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<TurnstileWidget onVerify={first} />);
    await waitFor(() => expect(fake.api.render).toHaveBeenCalledTimes(1));

    rerender(<TurnstileWidget onVerify={second} />);
    fake.renders[0]?.options.callback?.("tok-2");
    expect(second).toHaveBeenCalledWith("tok-2");
    expect(first).not.toHaveBeenCalled();
    expect(fake.api.render).toHaveBeenCalledTimes(1);
  });

  it("resetTurnstile resets the live widget by id, and nothing after unmount", async () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x-site";
    const fake = installFakeTurnstile();
    const { TurnstileWidget, resetTurnstile } = await freshModule();
    const { unmount } = render(<TurnstileWidget />);
    await waitFor(() => expect(fake.api.render).toHaveBeenCalledTimes(1));

    resetTurnstile();
    expect(fake.resets).toEqual(["widget-1"]);

    unmount();
    resetTurnstile();
    expect(fake.resets).toEqual(["widget-1"]);
  });

  it("retries the script on the next mount if the first download failed", async () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x-site";
    const { TurnstileWidget } = await freshModule();
    const first = render(<TurnstileWidget />);
    turnstileScripts()[0]?.dispatchEvent(new Event("error"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(turnstileScripts()).toHaveLength(0);
    first.unmount();

    render(<TurnstileWidget />);
    expect(turnstileScripts()).toHaveLength(1);
    const fake = finishScriptLoad();
    await waitFor(() => expect(fake.api.render).toHaveBeenCalledTimes(1));
  });
});

/**
 * The unconfigured-key path, which is the environment every test and every
 * local `pnpm dev` actually runs in: `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is BLANK
 * in the checked-in `.env.local`.
 *
 * `registerRequestSchema` requires a NON-EMPTY `turnstileToken`, so a form that
 * sent `""` (or omitted the field) would be rejected at the API's zod boundary
 * with a 400 that looks exactly like a form bug and is a configuration one. The
 * placeholder keeps registration working with no Cloudflare account, and the
 * API's `AlwaysAllowCaptchaVerifier` — bound whenever TURNSTILE_SECRET_KEY is
 * unset — accepts it. In production `libs/config` demands the secret, so the
 * real verifier runs and this string is rejected by Cloudflare like any forgery.
 */
describe("readTurnstileToken", () => {
  const original = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  });
  afterEach(() => {
    // Restored rather than deleted: `process.env` is shared across the files a
    // vitest worker runs, so a leaked site key would silently change how another
    // suite's form behaves.
    if (original === undefined) {
      delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    } else {
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = original;
    }
  });

  function formWithToken(value: string): HTMLFormElement {
    const form = document.createElement("form");
    const input = document.createElement("input");
    input.name = "cf-turnstile-response";
    input.value = value;
    form.appendChild(input);
    document.body.appendChild(form);
    return form;
  }

  it("returns the self-describing placeholder when no site key is configured", () => {
    expect(readTurnstileToken(formWithToken("a-real-token"))).toBe(
      UNCONFIGURED_TURNSTILE_TOKEN,
    );
  });

  it("never returns an empty string, which the API's schema rejects", () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x4AAAAAAA_test_site_key";
    // Either a real token or null — never "", which would 400 at the API's zod
    // boundary and read as a form bug.
    expect(readTurnstileToken(document.createElement("form"))).toBeNull();
  });

  it("returns the solved token once the widget has injected one", () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x4AAAAAAA_test_site_key";
    expect(readTurnstileToken(formWithToken("solved-abc"))).toBe("solved-abc");
  });

  it("REFUSES LOCALLY when the site key is configured but nothing was solved", () => {
    // THIS TEST ASSERTED THE OPPOSITE, and argued for it. The argument fails on
    // one fact: NEXT_PUBLIC_TURNSTILE_SITE_KEY is inlined at BUILD time while
    // the API's secret is a runtime variable, so an image built before the key
    // existed takes this branch for EVERY visitor. The placeholder then turns a
    // deployment-ordering mistake into a silent, total sign-up outage in which
    // the API's "bot verification failed" blames the customer's form.
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x4AAAAAAA_test_site_key";
    expect(readTurnstileToken(formWithToken(""))).toBeNull();
  });
});
