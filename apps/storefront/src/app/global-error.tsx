"use client";

import { useEffect } from "react";
import { ErrorDetails } from "@/components/error-details";
import "./globals.css";

/**
 * The outermost safety net. Only fires if `[locale]/layout.tsx` ITSELF
 * throws — this storefront has no top-level `app/layout.tsx`, so
 * `[locale]/layout.tsx` is the root document (renders `<html>`/`<body>`,
 * loads fonts, wraps everything in `NextIntlClientProvider`). A failure
 * there is rare (its one data fetch, `fetchCategories`, is already caught),
 * but it's the only failure `[locale]/error.tsx` cannot catch, because that
 * boundary sits INSIDE the layout it would need to protect against.
 *
 * MUST RENDER ITS OWN `<html>`/`<body>` — Next.js requires this, since a
 * `global-error.tsx` fully replaces the tree it sits above, provider
 * included. That is also why this file hardcodes a short bilingual (ES + EN)
 * message rather than using `next-intl`: `useTranslations` needs
 * `NextIntlClientProvider`, which is exactly what this file exists to
 * render without. This is a second, deliberate exception to "everything
 * user-facing is translated," alongside the i18n-navigation-module
 * exemption already recorded in CLAUDE.md — both exist because the
 * component in question sits structurally outside the thing the rule
 * assumes is present.
 */
export default function GlobalError({
  error,
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body className="font-sans antialiased">
        <div className="mx-auto flex max-w-xl flex-col items-center px-6 py-24 text-center">
          <h1 className="text-2xl font-semibold text-ink">
            Algo ha ido mal / Something went wrong
          </h1>
          <p className="mt-3 text-muted">
            Ha ocurrido un error inesperado. Puedes intentarlo de nuevo o volver al inicio.
            <br />
            An unexpected error occurred. You can try again or go back home.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => reset()}
              className="rounded bg-accent px-6 py-3 text-sm font-medium text-white transition hover:opacity-90"
            >
              Reintentar / Try again
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages --
                Deliberate plain <a>, not an oversight: `@/i18n/navigation`'s
                Link depends on next-intl context this file renders WITHOUT
                by construction (see the file doc comment above), and this
                boundary fires precisely when something in the app shell may
                have already failed — reaching for another app abstraction
                here undermines the one thing this file is for. This is the
                same reasoning Next.js's own docs use a plain <a> in their
                global-error.tsx example. */}
            <a
              href="/"
              className="rounded border border-line px-6 py-3 text-sm font-medium text-ink transition hover:border-accent hover:text-accent"
            >
              Volver al inicio / Go home
            </a>
          </div>
          <ErrorDetails
            error={error}
            labels={{
              showDetails: "Ver detalles técnicos / Show technical details",
              copyDetails: "Copiar detalles / Copy details",
              copied: "Copiado ✓ / Copied ✓",
              copyFailed: "No se pudo copiar / Could not copy",
            }}
          />
        </div>
      </body>
    </html>
  );
}
