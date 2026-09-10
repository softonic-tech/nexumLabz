import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  TurnstileWidget,
  UNCONFIGURED_TURNSTILE_TOKEN,
  readTurnstileToken,
} from "@/components/turnstile-widget";

describe("TurnstileWidget", () => {
  const original = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  });
  afterEach(() => {
    if (original === undefined) {
      delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    } else {
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = original;
    }
  });

  it("renders nothing when no site key is configured", () => {
    const { container } = render(<TurnstileWidget />);
    expect(container.querySelector(".cf-turnstile")).toBeNull();
  });

  it("renders the Turnstile container with the site key when configured", () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "0x4AAAAAAA_test_site_key";
    const { container } = render(<TurnstileWidget />);
    const widget = container.querySelector(".cf-turnstile");
    expect(widget).not.toBeNull();
    expect(widget?.getAttribute("data-sitekey")).toBe("0x4AAAAAAA_test_site_key");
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
