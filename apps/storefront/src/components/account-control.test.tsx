import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { CSRF_COOKIE_NAME } from "@nexum/session";

import { AccountControl, viewerLabel } from "@/components/account-control";
import esMessages from "../../messages/es.json";

const refresh = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }),
}));

/**
 * The header's account control.
 *
 * The security-relevant behaviour here is the sign-out request: it must carry
 * the double-submit CSRF header, because the route refuses it otherwise and the
 * visible symptom would be a sign-out button that silently does nothing.
 */

function renderControl(
  viewer: { firstName: string | null; email: string } | null,
  accountHref: string | null = null,
) {
  return render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <AccountControl viewer={viewer} accountHref={accountHref} />
    </NextIntlClientProvider>,
  );
}

describe("viewerLabel", () => {
  it("prefers the first name", () => {
    expect(viewerLabel({ firstName: "Ana", email: "ana@example.test" })).toBe("Ana");
  });

  it("falls back to the email LOCAL PART, never the whole address", () => {
    expect(viewerLabel({ firstName: null, email: "ana@example.test" })).toBe("ana");
  });

  it("ignores a blank first name rather than greeting an empty string", () => {
    expect(viewerLabel({ firstName: "   ", email: "ana@example.test" })).toBe("ana");
  });
});

describe("<AccountControl />", () => {
  beforeEach(() => {
    document.cookie = `${CSRF_COOKIE_NAME}=csrf-token-value`;
    refresh.mockReset();
  });

  afterEach(() => {
    document.cookie = `${CSRF_COOKIE_NAME}=; max-age=0`;
    vi.unstubAllGlobals();
  });

  it("offers sign-in when anonymous", () => {
    renderControl(null);
    expect(screen.getByRole("link", { name: "Iniciar sesión" })).toHaveAttribute("href", "/sign-in");
    expect(screen.queryByRole("button", { name: "Cerrar sesión" })).not.toBeInTheDocument();
  });

  it("greets a signed-in customer and offers sign-out", () => {
    renderControl({ firstName: "Ana", email: "ana@example.test" });
    expect(screen.getByTestId("account-viewer")).toHaveTextContent("Hola, Ana");
    expect(screen.getByRole("button", { name: "Cerrar sesión" })).toBeInTheDocument();
  });

  it("sends the CSRF header on sign-out, or the route refuses it", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    renderControl({ firstName: "Ana", email: "ana@example.test" });
    await user.click(screen.getByRole("button", { name: "Cerrar sesión" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/auth/logout");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("x-csrf-token")).toBe("csrf-token-value");
  });

  it("refreshes from the server after signing out", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })));

    const user = userEvent.setup();
    renderControl({ firstName: "Ana", email: "ana@example.test" });
    await user.click(screen.getByRole("button", { name: "Cerrar sesión" }));

    // The header is rendered by the layout from a SERVER-read cookie, so without
    // this the control would keep claiming the visitor is signed in.
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("still refreshes when the sign-out REQUEST fails", async () => {
    // The route clears the cookie unconditionally, so a UI that kept showing the
    // signed-in state after a network error would be lying about the session.
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));

    const user = userEvent.setup();
    renderControl({ firstName: "Ana", email: "ana@example.test" });
    await user.click(screen.getByRole("button", { name: "Cerrar sesión" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("offers no dashboard link when no origin is configured", () => {
    // An unset origin hides the control rather than guessing a hostname: a link
    // to the wrong deployment looks exactly like a working one.
    renderControl({ firstName: "Ana", email: "ana@example.test" }, null);
    expect(screen.queryByTestId("account-dashboard-link")).not.toBeInTheDocument();
    // The greeting still renders — the customer is signed in either way.
    expect(screen.getByTestId("account-viewer")).toHaveTextContent("Hola, Ana");
  });

  it("links to the dashboard when an origin IS configured", () => {
    renderControl({ firstName: "Ana", email: "ana@example.test" }, "https://account.test/");
    const link = screen.getByTestId("account-dashboard-link");
    expect(link).toHaveTextContent("Ir al panel");
    expect(link).toHaveAttribute("href", "https://account.test/");
  });

  it("is a plain anchor, because the dashboard is a different app", () => {
    // The i18n Link would try to resolve it as a route in THIS app's tree.
    renderControl({ firstName: "Ana", email: "ana@example.test" }, "https://account.test/");
    expect(screen.getByTestId("account-dashboard-link").tagName).toBe("A");
  });
});
