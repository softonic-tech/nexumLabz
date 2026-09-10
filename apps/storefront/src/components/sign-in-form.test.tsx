import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { CSRF_COOKIE_NAME } from "@nexum/session";

import { SignInForm } from "@/components/sign-in-form";
import esMessages from "../../messages/es.json";

const push = vi.fn();
const refresh = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push, refresh, replace: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

/**
 * Storefront sign-in.
 *
 * Two properties matter more than the happy path: the form must NEVER render the
 * API's own English, and a token must never appear anywhere the browser can keep
 * it — the route answers with the customer only, and the session lives in a
 * sealed httpOnly cookie the form cannot see.
 */

function envelope(code: string) {
  return new Response(
    JSON.stringify({
      error: { code, message: "Invalid email or password", requestId: "req-1" },
    }),
    { status: 401, headers: { "content-type": "application/json" } },
  );
}

/**
 * THREE STAGES NOW: email, then password, then (if enrolled) the second factor.
 *
 * The first stage MAKES NO NETWORK CALL. That is the whole design constraint and
 * it is asserted below: any server response that varies by address — "we don't
 * know that email", a different next screen, even a different latency — is the
 * account-existence oracle that the API's identical `invalidCredentials()` and
 * its dummy-scrypt burn exist to remove. Splitting the form must not put one
 * back in the client.
 */
async function enterEmail(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Correo electrónico"), "ana@example.test");
  await user.click(screen.getByRole("button", { name: "Continuar" }));
}

function renderForm() {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <SignInForm />
    </NextIntlClientProvider>,
  );
}

async function submit(user: ReturnType<typeof userEvent.setup>) {
  renderForm();
  await enterEmail(user);
  await user.type(await screen.findByLabelText("Contraseña"), "hunter2hunter2");
  await user.click(screen.getByRole("button", { name: "Iniciar sesión" }));
}

describe("<SignInForm />", () => {
  beforeEach(() => {
    document.cookie = `${CSRF_COOKIE_NAME}=csrf-token-value`;
    push.mockReset();
    refresh.mockReset();
  });

  afterEach(() => {
    document.cookie = `${CSRF_COOKIE_NAME}=; max-age=0`;
    vi.unstubAllGlobals();
  });

  it("posts to this app's OWN route, never to the API", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ requiresTwoFactor: false, customer: {} }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await submit(userEvent.setup());

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    // Posting straight to /v1/auth/login would hand the browser a token pair.
    expect(url).toBe("/api/auth/login");
    expect(new Headers(init.headers).get("x-csrf-token")).toBe("csrf-token-value");
  });

  it("translates a credentials failure instead of showing the API's English", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(envelope("UNAUTHENTICATED")));

    await submit(userEvent.setup());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Correo o contraseña incorrectos.");
    expect(alert).not.toHaveTextContent("Invalid email or password");
  });

  it("translates a rate-limit distinctly from a wrong password", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(envelope("RATE_LIMITED")));

    await submit(userEvent.setup());

    expect(await screen.findByRole("alert")).toHaveTextContent("Demasiados intentos");
  });

  it("falls back to a generic message for an UNKNOWN code", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(envelope("SOMETHING_NEW")));

    await submit(userEvent.setup());

    expect(await screen.findByRole("alert")).toHaveTextContent("No hemos podido iniciar sesión");
  });

  it("shows a generic message when the request itself fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));

    await submit(userEvent.setup());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("No hemos podido iniciar sesión");
    expect(alert).not.toHaveTextContent("offline");
  });

  it("advances to the second factor WITHOUT creating a session", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ requiresTwoFactor: true }), { status: 200 }),
      ),
    );

    await submit(userEvent.setup());

    expect(await screen.findByLabelText("Código de verificación")).toBeInTheDocument();
    // Credentials alone are not authentication once TOTP is enrolled, so nothing
    // navigates and no refresh is issued on this leg.
    expect(push).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("refreshes from the server on success, so the header reflects the session", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ requiresTwoFactor: false, customer: {} }), { status: 200 }),
      ),
    );

    await submit(userEvent.setup());

    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
});

describe("<SignInForm /> — the email stage", () => {
  beforeEach(() => {
    document.cookie = `${CSRF_COOKIE_NAME}=csrf-token-value`;
    push.mockReset();
    refresh.mockReset();
  });

  afterEach(() => {
    document.cookie = `${CSRF_COOKIE_NAME}=; max-age=0`;
    vi.unstubAllGlobals();
  });

  it("asks for the email first and does NOT show the password yet", () => {
    renderForm();
    expect(screen.getByLabelText("Correo electrónico")).toBeInTheDocument();
    expect(screen.queryByLabelText("Contraseña")).not.toBeInTheDocument();
  });

  it("makes NO network call to advance past the email — no account oracle", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    renderForm();
    await enterEmail(userEvent.setup());

    // Step one is pure client state. Asking the server anything here would let a
    // caller enumerate which addresses have accounts, one request at a time.
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await screen.findByLabelText("Contraseña")).toBeInTheDocument();
  });

  it("shows the address it is about to sign in with, and a way back", async () => {
    vi.stubGlobal("fetch", vi.fn());
    renderForm();
    const user = userEvent.setup();
    await enterEmail(user);

    expect(screen.getByText(/ana@example\.test/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cambiar" }));
    expect(await screen.findByLabelText("Correo electrónico")).toBeInTheDocument();
    expect(screen.queryByLabelText("Contraseña")).not.toBeInTheDocument();
  });

  it("offers the email-code affordance as INERT, not as a broken button", async () => {
    // The OTP endpoints land in a later wave. A disabled control with copy says
    // "not yet"; a live one that 404s says "this product is broken".
    vi.stubGlobal("fetch", vi.fn());
    renderForm();
    await enterEmail(userEvent.setup());

    const otp = screen.getByRole("button", { name: /Enviarme un código por correo/ });
    expect(otp).toBeDisabled();
    expect(screen.getByText("Muy pronto.")).toBeInTheDocument();
  });

  it("links to registration in translated copy", () => {
    renderForm();
    expect(screen.getByRole("link", { name: "Crear cuenta" })).toHaveAttribute(
      "href",
      "/sign-up",
    );
  });
});
