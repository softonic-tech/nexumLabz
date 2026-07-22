"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { DEFAULT_STOREFRONT_LOCALE, isStorefrontLocale } from "@nexum/i18n";

import { sendContactMessage } from "@/lib/api";
import { TurnstileWidget } from "./turnstile-widget";

type FormState = "idle" | "sending" | "sent" | "error";

export function ContactForm() {
  const t = useTranslations("contact");

  // The locale drives the language of the ACKNOWLEDGEMENT EMAIL, not the
  // routing. The previous version never sent it, so an English visitor's
  // auto-reply arrived in Spanish — the server's schema default.
  const activeLocale = useLocale();
  const locale = isStorefrontLocale(activeLocale) ? activeLocale : DEFAULT_STOREFRONT_LOCALE;

  const [state, setState] = useState<FormState>("idle");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState("sending");
    // Turnstile renders implicitly and injects a hidden
    // `cf-turnstile-response` input into this form; read it here. Absent (no
    // site key configured) → the server skips verification.
    const token = new FormData(e.currentTarget).get("cf-turnstile-response");
    try {
      // Straight to the API, NOT through a Next route handler — see the note in
      // `@/lib/api/contact`: proxying would collapse the API's per-IP contact
      // throttle into one site-wide bucket.
      await sendContactMessage({
        name,
        email,
        message,
        locale,
        // An explicit null, never an omitted key: the contract models "I have no
        // captcha token" as a value the server can act on.
        turnstileToken: typeof token === "string" && token.length > 0 ? token : null,
      });
      setState("sent");
    } catch {
      setState("error");
    }
  }

  return (
    <div className="min-h-screen bg-base">
      <section className="mx-auto max-w-2xl px-6 py-20">
        <h1
          className="reveal mb-4 text-3xl font-semibold text-ink sm:text-4xl"
          style={{ animationDelay: "0s" }}
        >
          {t("heading")}
        </h1>
        <p
          className="reveal mb-10 text-muted"
          style={{ animationDelay: "0.1s" }}
        >
          {t("intro")}
        </p>

        {state === "sent" ? (
          <div className="reveal rounded-lg border border-accent/40 bg-accent/10 p-6 text-accent-ink">
            {t("sent")}
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="reveal space-y-6"
            style={{ animationDelay: "0.2s" }}
          >
            <div>
              <label
                htmlFor="name"
                className="mb-1 block text-sm font-medium text-muted"
              >
                {t("name")}
              </label>
              <input
                id="name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-line bg-paper px-4 py-3 text-ink placeholder:text-muted2 focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="email"
                className="mb-1 block text-sm font-medium text-muted"
              >
                {t("email")}
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-line bg-paper px-4 py-3 text-ink placeholder:text-muted2 focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="message"
                className="mb-1 block text-sm font-medium text-muted"
              >
                {t("message")}
              </label>
              <textarea
                id="message"
                required
                rows={5}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="w-full rounded-lg border border-line bg-paper px-4 py-3 text-ink placeholder:text-muted2 focus:border-accent focus:outline-none"
              />
            </div>

            <TurnstileWidget />

            {state === "error" && (
              <p role="alert" className="text-sm text-red-600">{t("error")}</p>
            )}

            <button
              type="submit"
              disabled={state === "sending"}
              className="rounded-lg bg-accent px-6 py-3 font-medium text-white transition hover:opacity-90 disabled:opacity-50"
            >
              {state === "sending" ? t("sending") : t("send")}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
