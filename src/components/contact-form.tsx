"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

type FormState = "idle" | "sending" | "sent" | "error";

export function ContactForm() {
  const t = useTranslations("contact");
  const [state, setState] = useState<FormState>("idle");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState("sending");
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, message }),
      });
      setState(res.ok ? "sent" : "error");
    } catch {
      setState("error");
    }
  }

  return (
    <div className="min-h-screen bg-base">
      <section className="mx-auto max-w-2xl px-6 py-20">
        <h1
          className="reveal mb-4 text-3xl font-semibold text-white sm:text-4xl"
          style={{ animationDelay: "0s" }}
        >
          {t("heading")}
        </h1>
        <p
          className="reveal mb-10 text-zinc-400"
          style={{ animationDelay: "0.1s" }}
        >
          {t("intro")}
        </p>

        {state === "sent" ? (
          <div className="reveal rounded-lg border border-accent bg-surface p-6 text-accent">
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
                className="mb-1 block text-sm font-medium text-zinc-300"
              >
                {t("name")}
              </label>
              <input
                id="name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface px-4 py-3 text-white placeholder:text-zinc-600 focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="email"
                className="mb-1 block text-sm font-medium text-zinc-300"
              >
                {t("email")}
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface px-4 py-3 text-white placeholder:text-zinc-600 focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="message"
                className="mb-1 block text-sm font-medium text-zinc-300"
              >
                {t("message")}
              </label>
              <textarea
                id="message"
                required
                rows={5}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface px-4 py-3 text-white placeholder:text-zinc-600 focus:border-accent focus:outline-none"
              />
            </div>

            {state === "error" && (
              <p role="alert" className="text-sm text-red-400">{t("error")}</p>
            )}

            <button
              type="submit"
              disabled={state === "sending"}
              className="rounded-lg bg-accent px-6 py-3 font-medium text-base transition hover:opacity-90 disabled:opacity-50"
            >
              {state === "sending" ? t("sending") : t("send")}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
