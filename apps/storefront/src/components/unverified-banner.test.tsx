import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";

import { UnverifiedBanner } from "@/components/unverified-banner";
import { SESSION_CHANGED_EVENT } from "@/lib/session/session-changed";
import esMessages from "../../messages/es.json";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

/**
 * The "confirm your email" prompt.
 *
 * IT IS A PROMPT AND NOT A GATE, and that distinction is the point of the
 * component. Nothing in the API reads `emailVerifiedAt` to make a decision, so
 * gating the store on it would not enforce an existing rule — it would invent a
 * new one, retroactively, and lock out every customer who already has an
 * unverified account and has been ordering happily for months.
 */

function sessionResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function renderBanner() {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <UnverifiedBanner />
    </NextIntlClientProvider>,
  );
}

describe("<UnverifiedBanner />", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("prompts a signed-in customer whose address is unconfirmed", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(sessionResponse({ viewer: { firstName: "Ana", email: "a@b.test" }, emailVerified: false })),
    );

    renderBanner();

    expect(
      await screen.findByText("Confirma tu correo para asegurar tu cuenta."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Verificar ahora" })).toHaveAttribute(
      "href",
      "/verify-email",
    );
  });

  it("renders NOTHING for a verified customer", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(sessionResponse({ viewer: { firstName: "Ana", email: "a@b.test" }, emailVerified: true })),
    );

    const { container } = renderBanner();

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("renders NOTHING for an anonymous visitor", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(sessionResponse({ viewer: null, emailVerified: null })),
    );

    const { container } = renderBanner();

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("renders NOTHING while the answer is still unknown", () => {
    // The catalogue is ISR, so this resolves after hydration. Showing the banner
    // optimistically would flash "confirm your email" at every visitor including
    // the ones who already have — on a shared cached document.
    fetchMock.mockImplementation(() => new Promise(() => {}));

    const { container } = renderBanner();
    expect(container).toBeEmptyDOMElement();
  });

  it("stays quiet when the session endpoint is unreachable", async () => {
    fetchMock.mockImplementation(() => Promise.reject(new Error("offline")));

    const { container } = renderBanner();

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("stays quiet when the body is not the shape it expects", async () => {
    // PARSED, NOT ASSERTED — a drifted endpoint must degrade to silence rather
    // than render a prompt off a field that no longer means what it did.
    fetchMock.mockImplementation(() => Promise.resolve(sessionResponse({ nonsense: true })));

    const { container } = renderBanner();

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("re-asks when the session changes, so signing in reveals it", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(sessionResponse({ viewer: null, emailVerified: null })),
    );

    renderBanner();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    // It lives in the layout and does not remount on a client-side sign-in, so
    // it has to be told — the same reason `Header` listens for this event.
    fetchMock.mockImplementation(() =>
      Promise.resolve(sessionResponse({ viewer: { firstName: null, email: "a@b.test" }, emailVerified: false })),
    );
    window.dispatchEvent(new Event(SESSION_CHANGED_EVENT));

    expect(
      await screen.findByText("Confirma tu correo para asegurar tu cuenta."),
    ).toBeInTheDocument();
  });
});
