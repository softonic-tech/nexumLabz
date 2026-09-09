import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { Customer } from "@nexum/contracts";
import type { ApiResult } from "@/lib/api/errors";
import { ProfileForm } from "./profile-form";
import { buildCustomer } from "@/lib/account/fixtures";
import esMessages from "../../../messages/es.json";

type SaveResult = ApiResult<Customer>;

function renderForm(options: {
  customer?: Customer;
  onSave?: (input: unknown) => Promise<SaveResult>;
}) {
  const customer = options.customer ?? buildCustomer();
  const onSave =
    options.onSave ??
    vi.fn(async (): Promise<SaveResult> => ({ ok: true, status: 200, data: customer }));

  render(
    <NextIntlClientProvider locale="es" messages={esMessages}>
      <ProfileForm customer={customer} onSave={onSave} />
    </NextIntlClientProvider>,
  );

  return { onSave, customer };
}

describe("ProfileForm", () => {
  it("pre-fills the form from the customer", () => {
    renderForm({});

    expect(screen.getByLabelText(/Nombre/)).toHaveValue("Elena");
    expect(screen.getByLabelText(/Apellidos/)).toHaveValue("Ruiz");
  });

  it("shows the email but does not allow editing it", () => {
    // Changing an email is an identity operation requiring re-verification, so
    // the API's update schema omits the field entirely.
    renderForm({});

    const email = screen.getByLabelText(/Correo electrónico/);
    expect(email).toHaveValue("elena@example.com");
    expect(email).toBeDisabled();
  });

  it("submits trimmed values and the selected locale", async () => {
    const user = userEvent.setup();
    const { onSave } = renderForm({});

    const firstName = screen.getByLabelText(/^Nombre/);
    await user.clear(firstName);
    await user.type(firstName, "  Elena María  ");
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith({
        firstName: "Elena María",
        lastName: "Ruiz",
        phone: null,
        preferredLocale: "es",
      });
    });
  });

  it("sends null rather than an empty string for a cleared phone", async () => {
    // "" would persist an empty string that renders as a blank line on every
    // future invoice; null is how the contract spells "no phone".
    const user = userEvent.setup();
    const { onSave } = renderForm({
      customer: buildCustomer({ phone: "+34600111222" }),
    });

    await user.clear(screen.getByLabelText(/Teléfono/));
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ phone: null }),
      );
    });
  });

  it("blocks submission and reports the field when a required name is blank", async () => {
    const user = userEvent.setup();
    const { onSave } = renderForm({});

    await user.clear(screen.getByLabelText(/^Nombre/));
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(await screen.findByText("Introduce tu nombre.")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("marks an invalid field with aria-invalid so it is announced", async () => {
    const user = userEvent.setup();
    renderForm({});

    await user.clear(screen.getByLabelText(/^Nombre/));
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => {
      expect(screen.getByLabelText(/^Nombre/)).toHaveAttribute("aria-invalid", "true");
    });
  });

  it("confirms a successful save", async () => {
    const user = userEvent.setup();
    renderForm({});

    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(await screen.findByText("Perfil actualizado.")).toBeInTheDocument();
  });

  it("clears the success notice as soon as the customer edits again", async () => {
    // Leaving "Saved." on screen while the user types new values tells them
    // their in-progress edits are already stored. They are not.
    const user = userEvent.setup();
    renderForm({});

    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(await screen.findByText("Perfil actualizado.")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Teléfono/), "6");

    await waitFor(() => {
      expect(screen.queryByText("Perfil actualizado.")).not.toBeInTheDocument();
    });
  });

  it("renders server-side field errors inline on the offending input", async () => {
    const user = userEvent.setup();
    renderForm({
      onSave: vi.fn(
        async (): Promise<SaveResult> => ({
          ok: false,
          status: 400,
          error: {
            code: "VALIDATION_FAILED",
            message: "Validation failed",
            fields: [{ path: "phone", message: "Ese teléfono no es válido" }],
            reason: null,
            requestId: "req_v",
          },
        }),
      ),
    });

    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(await screen.findByText("Ese teléfono no es válido")).toBeInTheDocument();
    // A validation failure belongs on the field, not in a second banner saying
    // the same thing less usefully.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows a banner for failures that are not field-specific", async () => {
    const user = userEvent.setup();
    renderForm({
      onSave: vi.fn(
        async (): Promise<SaveResult> => ({
          ok: false,
          status: 500,
          error: {
            code: "INTERNAL_ERROR",
            message: "Something broke",
            fields: null,
            reason: null,
            requestId: "req_500",
          },
        }),
      ),
    });

    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Something broke");
    expect(alert).toHaveTextContent("req_500");
  });

  it("disables the controls while a save is in flight", async () => {
    const user = userEvent.setup();
    // `release` starts as a real function so its type stays callable: assigning
    // to a `| null` variable from inside a promise executor leaves TypeScript
    // believing it is still null at every later read.
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = () => resolve();
    });
    renderForm({
      onSave: vi.fn(async (): Promise<SaveResult> => {
        await gate;
        return { ok: true, status: 200, data: buildCustomer() };
      }),
    });

    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Guardando…" })).toBeDisabled();
    });
    expect(screen.getByLabelText(/^Nombre/)).toBeDisabled();

    release();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeEnabled();
    });
  });
});
