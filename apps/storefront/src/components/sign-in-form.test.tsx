import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { CSRF_COOKIE_NAME } from "@nexum/session";

import { SIGN_IN_CODE_ERROR_KEY, SIGN_IN_ERROR_KEY, SignInForm } from "@/components/sign-in-form";
import esMessages from "../../messages/es.json";
import enMessages from "../../messages/en.json";

const push = vi.fn();
const refresh = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push, refresh, replace: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

/**
 * The header resolves the viewer on the CLIENT — the catalogue is served from a
 * shared ISR cache, so a server-rendered identity would be baked into HTML every
 * visitor receives — and it lives in the layout, which SURVIVES this navigation.
 * `router.refresh()` re-renders server components and cannot reset client state,
 * so the header has to be told directly. Mocked here because it was previously
 * asserted by no test at all: the call could be deleted and the suite stayed
 * green, while a customer who signed in kept seeing "Iniciar sesión".
 */
const notifySessionChanged = vi.fn();
vi.mock("@/lib/session/session-changed", () => ({
  SESSION_CHANGED_EVENT: "nexum:session-changed",
  notifySessionChanged: () => {
    notifySessionChanged();
  },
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

/** The three code-flow controls, spelled once so a copy change lands in one place. */
const REQUEST_CODE = "Enviarme un código por correo";
const RESEND_CODE = "Enviar otro código";
const USE_PASSWORD = "Usar mi contraseña";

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

/** The dataLayer's account events, by name. */
function accountEvents(): unknown[] {
  return (window.dataLayer ?? []).flatMap((entry) =>
    typeof entry === "object" && entry !== null && "event" in entry ? [(entry as { event: unknown }).event] : [],
  );
}

describe("<SignInForm />", () => {
  beforeEach(() => {
    document.cookie = `${CSRF_COOKIE_NAME}=csrf-token-value`;
    push.mockReset();
    refresh.mockReset();
    notifySessionChanged.mockReset();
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

  it("pushes login only once the session exists — not on the first factor of a 2FA account", async () => {
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
    window.dataLayer = [];
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response(JSON.stringify({ requiresTwoFactor: true }), { status: 200 })),
      );
      await submit(userEvent.setup());
      await screen.findByLabelText("Código de verificación");
      expect(accountEvents()).toEqual([]);
    } finally {
      delete process.env.NEXT_PUBLIC_GTM_ID;
      delete window.dataLayer;
    }
  });

  it("pushes login with its method on success", async () => {
    process.env.NEXT_PUBLIC_GTM_ID = "GTM-KCDK35KC";
    window.dataLayer = [];
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response(JSON.stringify({ requiresTwoFactor: false, customer: {} }), { status: 200 })),
      );
      await submit(userEvent.setup());
      await waitFor(() => expect(accountEvents()).toEqual(["login"]));
      expect(window.dataLayer).toContainEqual(expect.objectContaining({ event: "login", method: "password" }));
    } finally {
      delete process.env.NEXT_PUBLIC_GTM_ID;
      delete window.dataLayer;
    }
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
    notifySessionChanged.mockReset();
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

  it("offers the email-code affordance as a LIVE control", async () => {
    vi.stubGlobal("fetch", vi.fn());
    renderForm();
    await enterEmail(userEvent.setup());

    // It used to be disabled with "coming soon" copy while the endpoints were
    // unbuilt. They are live and enforcing now, so the placeholder is gone
    // rather than left behind for the next reader to learn the wrong thing.
    expect(screen.getByRole("button", { name: REQUEST_CODE })).toBeEnabled();
    expect(screen.queryByText("Muy pronto.")).not.toBeInTheDocument();
  });

  it("links to registration in translated copy", () => {
    renderForm();
    expect(screen.getByRole("link", { name: "Crear cuenta" })).toHaveAttribute(
      "href",
      "/sign-up",
    );
  });
});

/**
 * EMAILED SIGN-IN CODES.
 *
 * The properties that matter here are not the happy path. They are:
 *
 *  * THE REQUEST LEG GOES DIRECT TO THE API, because it returns no token material
 *    and only token material earns a route handler. (Not throttling: the auth
 *    routes have no socket-keyed guard, unlike `/v1/contact`.)
 *  * THE VERIFY LEG DOES NOT, because it returns a token pair.
 *  * NOTHING THE UI SAYS DISTINGUISHES A KNOWN ADDRESS FROM AN UNKNOWN ONE. The
 *    API burns comparable work and answers an identical 202 either way; a copy
 *    key saying otherwise would rebuild the oracle in the browser and would pass
 *    every other test in this repo.
 */
describe("<SignInForm /> — the emailed sign-in code", () => {
  beforeEach(() => {
    document.cookie = `${CSRF_COOKIE_NAME}=csrf-token-value`;
    push.mockReset();
    refresh.mockReset();
    notifySessionChanged.mockReset();
  });

  afterEach(() => {
    document.cookie = `${CSRF_COOKIE_NAME}=; max-age=0`;
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  function accepted(): Response {
    return new Response(JSON.stringify({ status: "accepted" }), {
      status: 202,
      headers: { "content-type": "application/json" },
    });
  }

  function ok(body: unknown): Response {
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }

  /** Email stage -> credentials -> ask for a code -> the code stage. */
  async function reachCodeStage(user: ReturnType<typeof userEvent.setup>): Promise<void> {
    renderForm();
    await enterEmail(user);
    await user.click(screen.getByRole("button", { name: REQUEST_CODE }));
    await screen.findByLabelText("Código de acceso");
  }

  it("requests the code from the API ITSELF, never through a route handler", async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(accepted()));
    vi.stubGlobal("fetch", fetchMock);

    await reachCodeStage(userEvent.setup());

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    // A route handler here would be surface with no justification: this leg
    // returns no token material, which is the only thing that earns one.
    expect(url).toBe("https://api.test/v1/auth/login-code/request");
    expect(url).not.toContain("/api/auth/");
    expect(JSON.parse(String(init.body))).toEqual({
      email: "ana@example.test",
      turnstileToken: "turnstile-not-configured",
    });
  });

  it("says the SAME thing for every address once a code is requested", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => Promise.resolve(accepted())));

    await reachCodeStage(userEvent.setup());

    // Conditional copy — "we don't know that address", "check your inbox" — is
    // an account-existence oracle written in Spanish. This sentence has to hold
    // for a mailbox that exists and one that does not.
    expect(screen.getByText(/Si esa dirección tiene una cuenta/)).toBeInTheDocument();
  });

  it("REFUSES locally when the widget is configured but produced no token", async () => {
    // A site key IS set, so `readTurnstileToken` returns null rather than the
    // placeholder. Posting anyway earns a "Bot verification failed" the customer
    // cannot act on and which blames their form.
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "0x-site-key");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    renderForm();
    const user = userEvent.setup();
    await enterEmail(user);
    await user.click(screen.getByRole("button", { name: REQUEST_CODE }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No hemos podido verificar que eres una persona",
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Código de acceso")).not.toBeInTheDocument();
  });

  it("verifies the code through this app's OWN route, with the CSRF header", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => Promise.resolve(accepted()))
      .mockImplementationOnce(() =>
        Promise.resolve(ok({ requiresTwoFactor: false, customer: {} })),
      );
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    await reachCodeStage(user);
    await user.type(screen.getByLabelText("Código de acceso"), "123456");
    await user.click(screen.getByRole("button", { name: "Iniciar sesión" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    // This leg returns a token pair, which must never reach the browser.
    expect(url).toBe("/api/auth/otp/verify");
    expect(new Headers(init.headers).get("x-csrf-token")).toBe("csrf-token-value");
    expect(JSON.parse(String(init.body))).toEqual({
      email: "ana@example.test",
      loginCode: "123456",
    });
  });

  it("renders ONE identical rejection, whatever the API refused it for", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => Promise.resolve(accepted()))
      .mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              error: { code: "UNAUTHENTICATED", message: "Invalid email or password" },
            }),
            { status: 401, headers: { "content-type": "application/json" } },
          ),
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    await reachCodeStage(user);
    await user.type(screen.getByLabelText("Código de acceso"), "999999");
    await user.click(screen.getByRole("button", { name: "Iniciar sesión" }));

    const alert = await screen.findByRole("alert");
    // A bad code, an expired code, an exhausted code and an unknown account all
    // come back as this one status. The copy must not try to tell them apart —
    // and it must not talk about a password the customer never typed.
    expect(alert).toHaveTextContent("Ese código no es válido");
    expect(alert).not.toHaveTextContent("Invalid email or password");
    expect(alert).not.toHaveTextContent("contraseña");
  });

  it("re-posts the SAME code with the TOTP when a second factor is required", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => Promise.resolve(accepted()))
      .mockImplementationOnce(() => Promise.resolve(ok({ requiresTwoFactor: true })))
      .mockImplementationOnce(() =>
        Promise.resolve(ok({ requiresTwoFactor: false, customer: {} })),
      );
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    await reachCodeStage(user);
    await user.type(screen.getByLabelText("Código de acceso"), "123456");
    await user.click(screen.getByRole("button", { name: "Iniciar sesión" }));

    await user.type(await screen.findByLabelText("Código de verificación"), "654321");
    await user.click(screen.getByRole("button", { name: "Iniciar sesión" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const [url, init] = fetchMock.mock.calls[2] as [string, RequestInit];
    // The API is stateless between the legs: it deliberately does NOT consume
    // the code on the challenge, so the client sends it again rather than
    // trusting a server-side memory that does not exist.
    expect(url).toBe("/api/auth/otp/verify");
    expect(JSON.parse(String(init.body))).toEqual({
      email: "ana@example.test",
      loginCode: "123456",
      totpCode: "654321",
    });
  });

  it("announces the new session and navigates home on success", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => Promise.resolve(accepted()))
      .mockImplementationOnce(() =>
        Promise.resolve(ok({ requiresTwoFactor: false, customer: {} })),
      );
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    await reachCodeStage(user);
    await user.type(screen.getByLabelText("Código de acceso"), "123456");
    await user.click(screen.getByRole("button", { name: "Iniciar sesión" }));

    // The header resolves the viewer on the CLIENT and lives in the layout,
    // which survives this navigation, so `router.refresh()` alone cannot reset it.
    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
    expect(refresh).toHaveBeenCalled();
    // THE ASSERTION THE NAME PROMISES. Without it the announcement could be
    // deleted with every test still green, and the header would keep offering
    // "Iniciar sesión" to a customer who had just signed in.
    expect(notifySessionChanged).toHaveBeenCalled();
  });

  it("can send another code from the code stage", async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(accepted()));
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    await reachCodeStage(user);
    await user.click(screen.getByRole("button", { name: RESEND_CODE }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const [url] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe("https://api.test/v1/auth/login-code/request");
  });

  it("offers a way back to the password", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => Promise.resolve(accepted())));

    const user = userEvent.setup();
    await reachCodeStage(user);
    await user.click(screen.getByRole("button", { name: USE_PASSWORD }));

    expect(await screen.findByLabelText("Contraseña")).toBeInTheDocument();
    expect(screen.queryByLabelText("Código de acceso")).not.toBeInTheDocument();
  });
});

/**
 * The catalogue half of the closed-enum rule.
 *
 * The form reads its error copy through a TEMPLATE LITERAL, which no static scan
 * can resolve, and this is the worst possible place for a missing key: the
 * customer sees the raw path at the moment they cannot get in. The maps are
 * typed `satisfies Record<ErrorCode, string>`, so the component cannot invent a
 * key at runtime; what a type CANNOT check is whether both catalogues carry the
 * other end.
 */
describe("every error key this form can render exists in BOTH catalogues", () => {
  /** Set directly rather than through a map — there is no ErrorCode for it. */
  const LITERAL_KEYS = ["captcha"] as const;

  const KEYS = [
    ...new Set([
      ...Object.values(SIGN_IN_ERROR_KEY),
      ...Object.values(SIGN_IN_CODE_ERROR_KEY),
      ...LITERAL_KEYS,
    ]),
  ];

  it("covers both maps, so a deleted one cannot make this vacuous", () => {
    expect(Object.keys(SIGN_IN_ERROR_KEY).length).toBeGreaterThan(5);
    expect(Object.keys(SIGN_IN_CODE_ERROR_KEY).length).toBe(
      Object.keys(SIGN_IN_ERROR_KEY).length,
    );
  });

  it.each(KEYS)("resolves signIn.errors.%s in es and en", (key) => {
    for (const catalogue of [esMessages, enMessages]) {
      const errors: Record<string, string | undefined> = catalogue.signIn.errors;
      expect(typeof errors[key]).toBe("string");
    }
  });
});

/**
 * The account oracle, asserted as an ABSENCE.
 *
 * There is no code path to any of these keys today. This is what stops one being
 * added innocently in a translation PR, where nobody would think to look — copy
 * that distinguished a known address from an unknown one would rebuild exactly
 * what the API's identical 202 and its dummy-work burn exist to remove.
 */
describe("the sign-in copy carries no account-existence oracle", () => {
  it.each(["noAccount", "unknownAccount", "notRegistered", "accountNotFound"])(
    "has no signIn.errors.%s key",
    (key) => {
      for (const catalogue of [esMessages, enMessages]) {
        const errors: Record<string, string | undefined> = catalogue.signIn.errors;
        expect(errors[key]).toBeUndefined();
      }
    },
  );
});
