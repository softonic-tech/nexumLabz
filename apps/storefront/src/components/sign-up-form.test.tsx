import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";

import { SignUpForm } from "@/components/sign-up-form";
import esMessages from "../../messages/es.json";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

/**
 * Registration.
 *
 * TWO PROPERTIES MATTER MORE THAN THE HAPPY PATH.
 *
 * 1. IT POSTS TO THE API DIRECTLY. Proxying through a Next route handler would
 *    collapse the API's per-socket register throttle into one site-wide bucket.
 * 2. THERE IS NO "that address is taken" BRANCH, in code or in copy. The
 *    endpoint answers identically for a fresh and an existing address; a UI that
 *    distinguished them would rebuild the account-existence oracle while passing
 *    every other test in the repo.
 */

function accepted(): Response {
  return new Response(JSON.stringify({ status: "accepted" }), {
    status: 202,
    headers: { "content-type": "application/json" },
  });
}

function envelope(status: number, code: string): Response {
  return new Response(
    JSON.stringify({
      // `errorEnvelopeSchema` is `.strict()` and REQUIRES `timestamp`.
      error: {
        code,
        message: "Rate limit exceeded for register",
        requestId: "req-9",
        timestamp: "2026-09-10T10:00:00.000Z",
      },
    }),
    { status, headers: { "content-type": "application/json" } },
  );
}

function renderForm() {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <SignUpForm />
    </NextIntlClientProvider>,
  );
}

async function fillAndSubmit(
  user: ReturnType<typeof userEvent.setup>,
  password = "una-frase-larga-y-segura",
): Promise<void> {
  await user.type(screen.getByLabelText("Nombre"), "Ana");
  await user.type(screen.getByLabelText("Apellidos"), "Ruiz");
  await user.type(screen.getByLabelText("Correo electrónico"), "ana@example.test");
  await user.type(screen.getByLabelText("Contraseña"), password);
  await user.click(screen.getByRole("button", { name: "Crear cuenta" }));
}

/** The dataLayer's account events, by name. */
function accountEvents(): unknown[] {
  return (window.dataLayer ?? []).flatMap((entry) =>
    typeof entry === "object" && entry !== null && "event" in entry ? [(entry as { event: unknown }).event] : [],
  );
}

describe("<SignUpForm />", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockImplementation(() => Promise.resolve(accepted()));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts to the API ITSELF, not through a storefront route handler", async () => {
    renderForm();
    await fillAndSubmit(userEvent.setup());

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.test/v1/auth/register");
    expect(url).not.toContain("/api/auth/");
  });

  it("sends a NON-EMPTY turnstile token even with no site key configured", async () => {
    // The checked-in `.env.local` leaves NEXT_PUBLIC_TURNSTILE_SITE_KEY blank, so
    // the widget renders nothing. Without the placeholder the body would fail
    // `turnstileToken: z.string().min(1)` at the API — a 400 that reads as a form
    // bug and is a configuration one.
    renderForm();
    await fillAndSubmit(userEvent.setup());

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body: unknown = JSON.parse(String(init.body));
    expect(body).toMatchObject({ turnstileToken: "turnstile-not-configured" });
  });

  it("carries the active locale, so the verification mail is in the right language", async () => {
    renderForm();
    await fillAndSubmit(userEvent.setup());

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({ preferredLocale: "es" });
  });

  it("renders the NEUTRAL confirmation and never claims an account was created", async () => {
    renderForm();
    await fillAndSubmit(userEvent.setup());

    expect(await screen.findByText("Revisa tu correo")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Si esa dirección puede registrarse, te hemos enviado un enlace para confirmar tu cuenta.",
      ),
    ).toBeInTheDocument();
    // The form is gone: there is nothing to retry and re-submitting would spend
    // another rate-limited attempt for no information.
    expect(screen.queryByLabelText("Contraseña")).not.toBeInTheDocument();
  });

  it("pushes sign_up once the API accepted the registration", async () => {
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
    window.dataLayer = [];
    try {
      renderForm();
      await fillAndSubmit(userEvent.setup());
      await screen.findByText("Revisa tu correo");
      expect(accountEvents()).toEqual(["sign_up"]);
    } finally {
      delete process.env.NEXT_PUBLIC_GTM_ID;
      delete window.dataLayer;
    }
  });

  it("shows the SAME neutral confirmation for an address that already exists", async () => {
    // The API returns an identical 202 in both cases, so this is really a test
    // that the component has nowhere to branch. If a duplicate ever renders
    // something different, the oracle is back.
    renderForm();
    await fillAndSubmit(userEvent.setup());
    expect(await screen.findByText("Revisa tu correo")).toBeInTheDocument();
  });

  it("checks the password policy locally, spending no rate-limit budget", async () => {
    renderForm();
    await fillAndSubmit(userEvent.setup(), "corta");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Mínimo 12 caracteres.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("translates a rate limit instead of showing the API's English", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(envelope(429, "RATE_LIMITED")));
    renderForm();
    await fillAndSubmit(userEvent.setup());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Demasiados intentos");
    expect(alert).not.toHaveTextContent("Rate limit exceeded");
  });

  it("falls back to generic translated copy for an unknown code", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(envelope(500, "SOMETHING_NEW")));
    renderForm();
    await fillAndSubmit(userEvent.setup());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No hemos podido completar el registro",
    );
  });

  it("shows generic translated copy when the request itself fails", async () => {
    fetchMock.mockImplementation(() => Promise.reject(new Error("offline")));
    renderForm();
    await fillAndSubmit(userEvent.setup());

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("No hemos podido completar el registro");
    expect(alert).not.toHaveTextContent("offline");
  });

  it("leaves marketing consent OFF unless the customer opts in", async () => {
    renderForm();
    const user = userEvent.setup();
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    await fillAndSubmit(user);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({ marketingConsent: false });
  });

  it("sends marketing consent when the customer ticks the box", async () => {
    renderForm();
    const user = userEvent.setup();
    await user.click(screen.getByRole("checkbox"));
    await fillAndSubmit(user);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({ marketingConsent: true });
  });
});
