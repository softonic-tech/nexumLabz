import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";

import { AffiliateApplicationForm } from "@/components/affiliate-application-form";
import esMessages from "../../messages/es.json";
import enMessages from "../../messages/en.json";

/**
 * The affiliate application form's WIRING — same shape as
 * `contact-form.test.tsx`, which this mirrors closely: `lib/api/affiliate.ts`
 * already has a suite proving the transport, so what is worth covering here
 * is what THIS component hands it.
 */

const { submitAffiliateApplication, turnstile } = vi.hoisted(() => ({
  submitAffiliateApplication: vi.fn(),
  turnstile: { token: "" },
}));

vi.mock("@/lib/api", () => ({ submitAffiliateApplication }));

vi.mock("./turnstile-widget", () => ({
  TurnstileWidget: () =>
    turnstile.token === "" ? null : (
      <input type="hidden" name="cf-turnstile-response" value={turnstile.token} readOnly />
    ),
}));

type TestLocale = "es" | "en" | "de";

function renderForm(locale: TestLocale = "es") {
  const messages = locale === "en" ? enMessages : esMessages;
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <AffiliateApplicationForm />
    </NextIntlClientProvider>,
  );
}

async function fillAndSubmit(labels: {
  name: string;
  country: string;
  socialHandle: string;
  email: string;
  apply: string;
}) {
  await userEvent.type(screen.getByLabelText(labels.name), "Ana");
  await userEvent.selectOptions(screen.getByLabelText(labels.country), "ES");
  await userEvent.type(screen.getByLabelText(labels.socialHandle), "@ana.recovers");
  await userEvent.type(screen.getByLabelText(labels.email), "ana@example.com");
  await userEvent.click(screen.getByRole("button", { name: labels.apply }));
}

const ES_LABELS = {
  name: esMessages.affiliate.form.name,
  country: esMessages.affiliate.form.country,
  socialHandle: esMessages.affiliate.form.socialHandle,
  email: esMessages.affiliate.form.email,
  apply: esMessages.affiliate.apply,
};

const EN_LABELS = {
  name: enMessages.affiliate.form.name,
  country: enMessages.affiliate.form.country,
  socialHandle: enMessages.affiliate.form.socialHandle,
  email: enMessages.affiliate.form.email,
  apply: enMessages.affiliate.apply,
};

beforeEach(() => {
  submitAffiliateApplication.mockReset();
  submitAffiliateApplication.mockResolvedValue({ received: true });
  turnstile.token = "";
});

describe("AffiliateApplicationForm", () => {
  it("sends the ACTIVE locale, which decides the acknowledgement email's language", async () => {
    renderForm("en");

    await fillAndSubmit(EN_LABELS);

    await waitFor(() => expect(submitAffiliateApplication).toHaveBeenCalledTimes(1));
    expect(submitAffiliateApplication).toHaveBeenCalledWith(
      expect.objectContaining({ locale: "en" }),
    );
  });

  it("sends the Spanish locale on the default-locale route", async () => {
    renderForm("es");

    await fillAndSubmit(ES_LABELS);

    await waitFor(() =>
      expect(submitAffiliateApplication).toHaveBeenCalledWith(
        expect.objectContaining({ locale: "es" }),
      ),
    );
  });

  it("falls back to the default locale for a segment we do not route", async () => {
    renderForm("de");

    await fillAndSubmit(ES_LABELS);

    await waitFor(() =>
      expect(submitAffiliateApplication).toHaveBeenCalledWith(
        expect.objectContaining({ locale: "es" }),
      ),
    );
  });

  it("submits what the applicant actually entered", async () => {
    renderForm("en");

    await fillAndSubmit(EN_LABELS);

    await waitFor(() =>
      expect(submitAffiliateApplication).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Ana",
          country: "ES",
          socialHandle: "@ana.recovers",
          email: "ana@example.com",
        }),
      ),
    );
  });

  it("sends an EXPLICIT null token when no captcha is configured", async () => {
    renderForm("en");

    await fillAndSubmit(EN_LABELS);

    await waitFor(() =>
      expect(submitAffiliateApplication).toHaveBeenCalledWith(
        expect.objectContaining({ turnstileToken: null }),
      ),
    );
  });

  it("forwards the Turnstile token that Cloudflare injected into the form", async () => {
    turnstile.token = "cf-token-123";
    renderForm("en");

    await fillAndSubmit(EN_LABELS);

    await waitFor(() =>
      expect(submitAffiliateApplication).toHaveBeenCalledWith(
        expect.objectContaining({ turnstileToken: "cf-token-123" }),
      ),
    );
  });

  it("replaces the form with the translated confirmation once accepted", async () => {
    renderForm("en");

    await fillAndSubmit(EN_LABELS);

    expect(await screen.findByText(enMessages.affiliate.form.sent)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: enMessages.affiliate.apply })).not.toBeInTheDocument();
  });

  it("keeps the typed fields on screen when the submission fails", async () => {
    submitAffiliateApplication.mockRejectedValue(new Error("upstream down"));
    renderForm("en");

    await fillAndSubmit(EN_LABELS);

    expect(await screen.findByRole("alert")).toHaveTextContent(enMessages.affiliate.form.error);
    expect(screen.getByLabelText(EN_LABELS.socialHandle)).toHaveValue("@ana.recovers");
  });

  it("blocks a second submit while the first is in flight", async () => {
    let release: (() => void) | undefined;
    submitAffiliateApplication.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = () => resolve();
        }),
    );
    renderForm("en");

    await fillAndSubmit(EN_LABELS);

    const button = await screen.findByRole("button", { name: enMessages.affiliate.form.sending });
    expect(button).toBeDisabled();

    release?.();
    await waitFor(() => expect(submitAffiliateApplication).toHaveBeenCalledTimes(1));
  });

  it("offers a country beyond the shipping zones — an affiliate can be anywhere", async () => {
    renderForm("en");

    const select = screen.getByLabelText(EN_LABELS.country);
    const options = Array.from(select.querySelectorAll("option")).map((o) => o.getAttribute("value"));

    expect(options).toContain("US");
  });
});
