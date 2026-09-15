"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";

import { submitAffiliateApplication } from "@/lib/api";
import { worldCountryOptions } from "@/lib/countries";
import { TurnstileWidget } from "./turnstile-widget";

/**
 * The affiliate sign-up form — §5 of
 * `docs/superpowers/specs/2026-09-15-storefront-admin-expansion.md`. Same
 * shape as `ContactForm`: local state, a plain `<form onSubmit>`, the
 * Turnstile widget read from `FormData` after it solves.
 */

type FormState = "idle" | "sending" | "sent" | "error";

export function AffiliateApplicationForm() {
  const t = useTranslations("affiliate");

  // Drives the acknowledgement email's language, not routing — same
  // reasoning `ContactForm` gives for its own identical line.
  const activeLocale = useLocale();
  const locale = isStorefrontLocale(activeLocale) ? activeLocale : DEFAULT_STOREFRONT_LOCALE;
  const countries = worldCountryOptions(locale);

  const [state, setState] = useState<FormState>("idle");
  const [name, setName] = useState("");
  const [country, setCountry] = useState("");
  const [socialHandle, setSocialHandle] = useState("");
  const [email, setEmail] = useState("");

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState("sending");
    // Turnstile renders implicitly and injects a hidden
    // `cf-turnstile-response` input into this form; read it here. Absent (no
    // site key configured) → the server skips verification.
    const token = new FormData(e.currentTarget).get("cf-turnstile-response");
    try {
      await submitAffiliateApplication({
        name,
        country,
        socialHandle,
        email,
        locale,
        // An explicit null, never an omitted key — same reasoning
        // `ContactForm` gives for its own identical line.
        turnstileToken: typeof token === "string" && token.length > 0 ? token : null,
      });
      setState("sent");
    } catch {
      setState("error");
    }
  }

  if (state === "sent") {
    return (
      <div className="reveal rounded-lg border border-accent/40 bg-accent/10 p-6 text-accent-ink">
        {t("form.sent")}
      </div>
    );
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="reveal space-y-6">
      <div>
        <label htmlFor="affiliate-name" className="mb-1 block text-sm font-medium text-muted">
          {t("form.name")}
        </label>
        <input
          id="affiliate-name"
          type="text"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded-lg border border-line bg-paper px-4 py-3 text-ink placeholder:text-muted2 focus:border-accent focus:outline-none"
        />
      </div>

      <div>
        <label htmlFor="affiliate-country" className="mb-1 block text-sm font-medium text-muted">
          {t("form.country")}
        </label>
        <select
          id="affiliate-country"
          required
          value={country}
          onChange={(e) => setCountry(e.target.value)}
          className="w-full rounded-lg border border-line bg-paper px-4 py-3 text-ink focus:border-accent focus:outline-none"
        >
          <option value="" disabled>
            {t("form.countryPlaceholder")}
          </option>
          {countries.map((entry) => (
            <option key={entry.code} value={entry.code}>
              {entry.name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label
          htmlFor="affiliate-social"
          className="mb-1 block text-sm font-medium text-muted"
        >
          {t("form.socialHandle")}
        </label>
        <input
          id="affiliate-social"
          type="text"
          required
          placeholder={t("form.socialHandlePlaceholder")}
          value={socialHandle}
          onChange={(e) => setSocialHandle(e.target.value)}
          className="w-full rounded-lg border border-line bg-paper px-4 py-3 text-ink placeholder:text-muted2 focus:border-accent focus:outline-none"
        />
      </div>

      <div>
        <label htmlFor="affiliate-email" className="mb-1 block text-sm font-medium text-muted">
          {t("form.email")}
        </label>
        <input
          id="affiliate-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full rounded-lg border border-line bg-paper px-4 py-3 text-ink placeholder:text-muted2 focus:border-accent focus:outline-none"
        />
      </div>

      <TurnstileWidget />

      {state === "error" && (
        <p role="alert" className="text-sm text-red-600">
          {t("form.error")}
        </p>
      )}

      <button
        type="submit"
        disabled={state === "sending"}
        className="inline-block rounded-lg bg-accent px-8 py-3 font-medium text-white transition hover:opacity-90 disabled:opacity-50"
      >
        {state === "sending" ? t("form.sending") : t("apply")}
      </button>
    </form>
  );
}
