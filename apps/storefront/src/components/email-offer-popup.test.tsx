import { act, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import esMessages from "../../messages/es.json";

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({ requestEmailOffer: vi.fn() }));
vi.mock("./turnstile-widget", () => ({ TurnstileWidget: () => null, readTurnstileToken: () => null }));

const { EmailOfferPopup } = await import("./email-offer-popup");

function renderPopup() {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <EmailOfferPopup />
    </NextIntlClientProvider>,
  );
}

/** Past the popup's open delay. */
async function waitOutDelay(): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(5_000);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem("nexum_age_gate_ok_v3", "1");
});

afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("<EmailOfferPopup /> — waits for the age gate", () => {
  it("opens after the delay once the age gate was answered — there is no cookie banner to wait for", async () => {
    renderPopup();
    await waitOutDelay();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("stays closed while the age gate is unanswered", async () => {
    window.localStorage.removeItem("nexum_age_gate_ok_v3");
    renderPopup();
    await waitOutDelay();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
