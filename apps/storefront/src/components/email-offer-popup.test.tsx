import { act, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import esMessages from "../../messages/es.json";
import { CONSENT_DECIDED_EVENT, CONSENT_STORAGE_KEY } from "@/lib/analytics/consent";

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
  process.env.NEXT_PUBLIC_GTM_ID = "GTM-TEST123";
});

afterEach(() => {
  vi.useRealTimers();
  delete process.env.NEXT_PUBLIC_GTM_ID;
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("<EmailOfferPopup /> — never covers an unanswered cookie banner", () => {
  it("stays closed while the cookie banner is unanswered, and opens once it is answered", async () => {
    renderPopup();
    await waitOutDelay();
    expect(screen.queryByRole("dialog")).toBeNull();

    window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify({ analytics: true, marketing: true }));
    act(() => {
      window.dispatchEvent(new Event(CONSENT_DECIDED_EVENT));
    });
    await waitOutDelay();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("opens even when the answer could not be stored (blocked storage)", async () => {
    renderPopup();
    act(() => {
      window.dispatchEvent(new Event(CONSENT_DECIDED_EVENT));
    });
    await waitOutDelay();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("opens for a returning visitor who already answered", async () => {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify({ analytics: false, marketing: false }));
    renderPopup();
    await waitOutDelay();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("does not wait for a banner that is never shown (no cookie-setting tracker)", async () => {
    delete process.env.NEXT_PUBLIC_GTM_ID;
    renderPopup();
    await waitOutDelay();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});
