import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { TurnstileWidget } from "@/components/turnstile-widget";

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
