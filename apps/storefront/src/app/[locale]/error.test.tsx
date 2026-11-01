import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";

import LocaleError from "@/app/[locale]/error";
import esMessages from "../../../messages/es.json";

function renderError(reset = vi.fn()) {
  const error = Object.assign(new Error("page blew up"), { digest: "abc123" });
  render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <LocaleError error={error} reset={reset} />
    </NextIntlClientProvider>,
  );
  return { reset };
}

describe("[locale]/error.tsx", () => {
  it("renders the translated fallback copy, not the raw error message", () => {
    renderError();

    expect(screen.getByText("Algo ha ido mal")).toBeInTheDocument();
    expect(screen.queryByText("page blew up")).not.toBeInTheDocument();
  });

  it("calls reset() when Reintentar is clicked", async () => {
    const { reset } = renderError();

    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("offers a plain link home", () => {
    renderError();

    const home = screen.getByRole("link", { name: "Volver al inicio" });
    expect(home).toHaveAttribute("href", "/es");
  });

  it("logs the real error to the console for anyone who does have devtools open", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    renderError();

    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("includes the error-details disclosure", () => {
    renderError();

    expect(screen.getByText("Ver detalles técnicos")).toBeInTheDocument();
  });
});
