import type { Locale } from "@nexum/contracts";

/**
 * The 503 maintenance response body.
 *
 * HAND-WRITTEN HTML, NOT A RENDERED REACT PAGE. Middleware runs before the
 * whole Next.js render pipeline — the root layout, its providers, next-intl's
 * own message loading — none of it is available here. Rendering a real React
 * tree to a string from Edge middleware is possible in principle but heavy
 * for what this is: a temporary operational notice, not a storefront page,
 * and the CLAUDE.md rule that every page renders the EU disclaimer through
 * `<Footer />` is about actual product pages a shopper reads to make a
 * purchase decision, not a utility response saying the store is briefly
 * unavailable.
 *
 * NO EXTERNAL ASSETS — no Google Fonts, no image, nothing this response
 * depends on fetching. An error page whose own rendering depends on a
 * further network request defeats the point of an error page: if that
 * request is what's failing, the fallback is unstyled or, worse, broken.
 * System font stacks only.
 */

const COPY: Readonly<Record<Locale, { title: string; heading: string; body: string }>> = {
  es: {
    title: "Nexum Labs — Mantenimiento",
    heading: "Volvemos enseguida",
    body: "Estamos actualizando la tienda. Inténtalo de nuevo en unos minutos.",
  },
  en: {
    title: "Nexum Labs — Maintenance",
    heading: "Back shortly",
    body: "We're updating the store. Please check back in a few minutes.",
  },
  fr: {
    title: "Nexum Labs — Maintenance",
    heading: "De retour bientôt",
    body: "La boutique est en cours de mise à jour. Veuillez revenir dans quelques minutes.",
  },
  nl: {
    title: "Nexum Labs — Onderhoud",
    heading: "Zo terug",
    body: "We werken de winkel bij. Probeer het over een paar minuten opnieuw.",
  },
};

export function maintenanceHtml(locale: Locale): string {
  const copy = COPY[locale];
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${copy.title}</title>
<style>
  :root { color-scheme: light; }
  body {
    margin: 0;
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #ffffff;
    color: #0d0f15;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    padding: 24px;
  }
  main { max-width: 420px; text-align: center; }
  h1 { font-size: 22px; font-weight: 600; margin: 0 0 12px; }
  p { margin: 0; color: rgba(13, 15, 21, .65); line-height: 1.5; }
  .mark {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 13px;
    letter-spacing: .04em;
    color: #2b2fd9;
    margin: 0 0 20px;
    text-transform: uppercase;
  }
</style>
</head>
<body>
<main>
  <p class="mark">Nexum Labs</p>
  <h1>${copy.heading}</h1>
  <p>${copy.body}</p>
</main>
</body>
</html>
`;
}
