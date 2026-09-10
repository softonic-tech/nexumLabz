import { StrictMode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";

import { VerifyEmailPanel } from "@/components/verify-email-panel";
import esMessages from "../../messages/es.json";

const searchParams = { current: new URLSearchParams() };

vi.mock("next/navigation", () => ({
  useSearchParams: () => searchParams.current,
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

function accepted(): Response {
  return new Response(JSON.stringify({ status: "accepted" }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function failure(): Response {
  return new Response(
    JSON.stringify({
      error: {
        code: "VALIDATION_FAILED",
        message: "Token is invalid or expired",
        requestId: "r",
        timestamp: "2026-09-10T10:00:00.000Z",
      },
    }),
    { status: 400, headers: { "content-type": "application/json" } },
  );
}

function renderPanel(query = "") {
  searchParams.current = new URLSearchParams(query);
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <VerifyEmailPanel />
    </NextIntlClientProvider>,
  );
}

describe("<VerifyEmailPanel />", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockImplementation(() => Promise.resolve(accepted()));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("POSTS the token from the page rather than redeeming it on GET", async () => {
    renderPanel("token=tok-1");

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.test/v1/auth/verify-email");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ token: "tok-1" });
  });

  it("redeems the single-use token ONCE under StrictMode's double mount", async () => {
    // Without the guard the second effect run burns the token, the API correctly
    // refuses it as already-used, and the customer is shown a failure for a
    // verification that actually succeeded — a bug only reproducible in dev.
    searchParams.current = new URLSearchParams("token=tok-strict");
    render(
      <StrictMode>
        <NextIntlClientProvider locale="es" messages={esMessages}>
          <VerifyEmailPanel />
        </NextIntlClientProvider>
      </StrictMode>,
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText("Correo verificado")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("shows the translated success copy", async () => {
    renderPanel("token=tok-2");
    expect(await screen.findByText("Correo verificado")).toBeInTheDocument();
  });

  it("translates a failure instead of rendering the API's English", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(failure()));
    renderPanel("token=bad");

    expect(await screen.findByText("No hemos podido verificar")).toBeInTheDocument();
    expect(screen.queryByText(/Token is invalid or expired/)).not.toBeInTheDocument();
  });

  it("asks for nothing when the link carries no token", async () => {
    renderPanel("");

    expect(
      await screen.findByText("Falta el código de verificación en el enlace."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("offers a resend control that posts to the API directly", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(failure()));
    renderPanel("token=bad");
    await screen.findByText("No hemos podido verificar");

    fetchMock.mockImplementation(() => Promise.resolve(accepted()));
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Correo electrónico"), "ana@example.test");
    await user.click(screen.getByRole("button", { name: "Enviar otro enlace" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe("https://api.test/v1/auth/resend-verification");
    expect(JSON.parse(String(init.body))).toEqual({
      email: "ana@example.test",
      turnstileToken: "turnstile-not-configured",
    });
  });

  it("answers a resend NEUTRALLY, whether or not the address exists", async () => {
    renderPanel("");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Correo electrónico"), "ana@example.test");
    await user.click(screen.getByRole("button", { name: "Enviar otro enlace" }));

    expect(
      await screen.findByText(
        "Si esa dirección necesita confirmarse, te hemos enviado un enlace nuevo.",
      ),
    ).toBeInTheDocument();
  });
});
