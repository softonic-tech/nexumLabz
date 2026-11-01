import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";

import { ContactForm } from "@/components/contact-form";
import esMessages from "../../messages/es.json";
import enMessages from "../../messages/en.json";

/**
 * The contact form's WIRING.
 *
 * `lib/api/contact.ts` already has a suite proving the transport: it posts
 * straight to `POST /v1/contact` rather than through a Next route handler, it
 * sends an explicit `null` token, and it defaults the locale to `es`. None of
 * that says anything about what this component hands it, and the migration
 * DELETED the old `app/api/contact/route.ts` and its test — so the component
 * wiring was the part with no cover at all.
 *
 * THE LOCALE IS THE POINT. It does not affect routing here; it selects the
 * language of the ACKNOWLEDGEMENT EMAIL the API sends back. The previous version
 * never sent it, so an English visitor's auto-reply arrived in Spanish — the
 * server schema's default. That is a silent, per-customer defect: nothing fails,
 * and the only witness is a stranger's inbox.
 *
 * The client is mocked at the module boundary (`@/lib/api`), and the Turnstile
 * widget is mocked because Cloudflare's script — not this component — is what
 * injects the hidden `cf-turnstile-response` input the submit handler reads.
 */

const { sendContactMessage, turnstile } = vi.hoisted(() => ({
  sendContactMessage: vi.fn(),
  /** Mutable so one file can cover both "captcha configured" and "not". */
  turnstile: { token: "" },
}));

vi.mock("@/lib/api", () => ({ sendContactMessage }));

vi.mock("./turnstile-widget", () => ({
  TurnstileWidget: () =>
    turnstile.token === "" ? null : (
      <input type="hidden" name="cf-turnstile-response" value={turnstile.token} readOnly />
    ),
}));

type TestLocale = "es" | "en" | "de";

function renderForm(locale: TestLocale = "es") {
  // `de` is not a routable locale; it exists here to exercise the narrowing.
  const messages = locale === "en" ? enMessages : esMessages;
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <ContactForm />
    </NextIntlClientProvider>,
  );
}

async function fillAndSubmit(labels: { name: string; email: string; message: string; send: string }) {
  await userEvent.type(screen.getByLabelText(labels.name), "Ana");
  await userEvent.type(screen.getByLabelText(labels.email), "ana@example.com");
  await userEvent.type(screen.getByLabelText(labels.message), "COA del lote 24-A?");
  await userEvent.click(screen.getByRole("button", { name: labels.send }));
}

const ES_LABELS = {
  name: esMessages.contact.name,
  email: esMessages.contact.email,
  message: esMessages.contact.message,
  send: esMessages.contact.send,
};

const EN_LABELS = {
  name: enMessages.contact.name,
  email: enMessages.contact.email,
  message: enMessages.contact.message,
  send: enMessages.contact.send,
};

beforeEach(() => {
  sendContactMessage.mockReset();
  sendContactMessage.mockResolvedValue({ sent: true });
  turnstile.token = "";
});

describe("ContactForm", () => {
  it("sends the ACTIVE locale, which decides the acknowledgement email's language", async () => {
    renderForm("en");

    await fillAndSubmit(EN_LABELS);

    await waitFor(() => expect(sendContactMessage).toHaveBeenCalledTimes(1));
    expect(sendContactMessage).toHaveBeenCalledWith(
      expect.objectContaining({ locale: "en" }),
    );
  });

  it("sends the Spanish locale on the default-locale route", async () => {
    renderForm("es");

    await fillAndSubmit(ES_LABELS);

    await waitFor(() =>
      expect(sendContactMessage).toHaveBeenCalledWith(expect.objectContaining({ locale: "es" })),
    );
  });

  it("falls back to the default locale for a segment we do not route", async () => {
    // `useLocale` is typed `string` — next-intl cannot know our vocabulary. An
    // unexpected value must degrade to the default (`en` since NX-05) rather than reach the request schema.
    renderForm("de");

    await fillAndSubmit(ES_LABELS);

    await waitFor(() =>
      expect(sendContactMessage).toHaveBeenCalledWith(expect.objectContaining({ locale: "en" })),
    );
  });

  it("submits what the visitor actually typed", async () => {
    renderForm("en");

    await fillAndSubmit(EN_LABELS);

    await waitFor(() =>
      expect(sendContactMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Ana",
          email: "ana@example.com",
          message: "COA del lote 24-A?",
        }),
      ),
    );
  });

  it("sends an EXPLICIT null token when no captcha is configured", async () => {
    // The contract models "I have no captcha token" as a value the server can act
    // on; an omitted key is indistinguishable from a client that forgot to send one.
    renderForm("en");

    await fillAndSubmit(EN_LABELS);

    await waitFor(() =>
      expect(sendContactMessage).toHaveBeenCalledWith(
        expect.objectContaining({ turnstileToken: null }),
      ),
    );
  });

  it("forwards the Turnstile token that Cloudflare injected into the form", async () => {
    turnstile.token = "cf-token-123";
    renderForm("en");

    await fillAndSubmit(EN_LABELS);

    await waitFor(() =>
      expect(sendContactMessage).toHaveBeenCalledWith(
        expect.objectContaining({ turnstileToken: "cf-token-123" }),
      ),
    );
  });

  it("replaces the form with the translated confirmation once accepted", async () => {
    renderForm("en");

    await fillAndSubmit(EN_LABELS);

    expect(await screen.findByText(enMessages.contact.sent)).toBeInTheDocument();
    // The form goes away: a visitor who cannot see their message any more must
    // not be invited to send it twice.
    expect(screen.queryByRole("button", { name: enMessages.contact.send })).not.toBeInTheDocument();
  });

  it("keeps the typed message on screen when the send fails", async () => {
    // Losing a written enquiry to a network blip is the one outcome worse than
    // the failure itself.
    sendContactMessage.mockRejectedValue(new Error("upstream down"));
    renderForm("en");

    await fillAndSubmit(EN_LABELS);

    expect(await screen.findByRole("alert")).toHaveTextContent(enMessages.contact.error);
    expect(screen.getByLabelText(EN_LABELS.message)).toHaveValue("COA del lote 24-A?");
  });

  it("blocks a second submit while the first is in flight", async () => {
    let release: (() => void) | undefined;
    sendContactMessage.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = () => resolve();
        }),
    );
    renderForm("en");

    await fillAndSubmit(EN_LABELS);

    const button = await screen.findByRole("button", { name: enMessages.contact.sending });
    expect(button).toBeDisabled();

    release?.();
    await waitFor(() => expect(sendContactMessage).toHaveBeenCalledTimes(1));
  });
});
