import type { Locale } from "@nexum/contracts";

/**
 * Product ratings and reviews, as the storefront renders them.
 *
 * THERE IS NO REVIEW SOURCE YET. Real, verified-buyer reviews are the planned
 * source; until they exist every product returns `null` here and the stars,
 * counts and ratings block simply do not render.
 *
 * THE SHOWCASE (client request, 2026-11-03) is a LOCAL PREVIEW ONLY, so the
 * client can see the layout before real reviews exist. It shows sample numbers
 * and sample texts, and it is gated TWICE:
 *   - `NEXT_PUBLIC_REVIEWS_SHOWCASE=1`, AND
 *   - a development build (`next dev`).
 * The production image is always a production build, so even a stray env var
 * on the deployment cannot put invented reviews in front of real shoppers —
 * which in the EU would be a banned practice (UCPD Annex I, fake reviews), not
 * a cosmetic issue. Both reads are literal `process.env.X` so Next inlines them.
 */

export interface ProductRating {
  /** 0–5, one decimal. */
  readonly average: number;
  readonly count: number;
}

export interface ProductReview {
  readonly author: string;
  /** Whole stars, 1–5. */
  readonly rating: number;
  readonly body: string;
}

export function reviewsShowcaseEnabled(): boolean {
  return (
    process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_REVIEWS_SHOWCASE === "1"
  );
}

/** The product's rating, or null when it has none to show. */
export function productRating(slug: string): ProductRating | null {
  return reviewsShowcaseEnabled() ? showcaseRating(slug) : null;
}

/** The product's reviews to list on its page — empty when it has none. */
export function productReviews(locale: Locale): readonly ProductReview[] {
  return reviewsShowcaseEnabled() ? SHOWCASE_REVIEWS[locale] : [];
}

// ---------------------------------------------------------------------------
// Showcase sample data — local preview only (see above).
// ---------------------------------------------------------------------------

/** Stable per slug, so a product shows the same sample on every render. */
function showcaseRating(slug: string): ProductRating {
  // The client's own example figure for Retatrutide.
  if (slug === "reta" || slug.startsWith("retatrutide")) return { average: 4.9, count: 883 };
  let hash = 0;
  for (const char of slug) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return { average: [4.8, 4.9, 5][hash % 3] ?? 4.9, count: 300 + (hash % 400) };
}

const SHOWCASE_REVIEWS: Readonly<Record<Locale, readonly ProductReview[]>> = {
  en: [
    { author: "Marc D.", rating: 5, body: "Arrived in three days, discreetly packed. The batch number matched the certificate on the site." },
    { author: "Sofia R.", rating: 5, body: "Clear documentation and fast replies from support. Will order again." },
    { author: "Jonas K.", rating: 5, body: "Well packaged and intact. Easy to check the COA on the lab's site." },
  ],
  es: [
    { author: "Marc D.", rating: 5, body: "Llegó en tres días y con un embalaje discreto. El número de lote coincidía con el certificado de la web." },
    { author: "Sofía R.", rating: 5, body: "Documentación clara y el soporte responde rápido. Volveré a pedir." },
    { author: "Jonas K.", rating: 5, body: "Bien embalado e intacto. Fácil comprobar el COA en la web del laboratorio." },
  ],
  fr: [
    { author: "Marc D.", rating: 5, body: "Arrivé en trois jours, emballage discret. Le numéro de lot correspondait au certificat du site." },
    { author: "Sofia R.", rating: 5, body: "Documentation claire et support réactif. Je recommanderai." },
    { author: "Jonas K.", rating: 5, body: "Bien emballé et intact. Facile de vérifier le COA sur le site du laboratoire." },
  ],
  nl: [
    { author: "Marc D.", rating: 5, body: "Binnen drie dagen geleverd, discreet verpakt. Het batchnummer kwam overeen met het certificaat op de site." },
    { author: "Sofia R.", rating: 5, body: "Duidelijke documentatie en snelle reacties van support. Ik bestel opnieuw." },
    { author: "Jonas K.", rating: 5, body: "Goed verpakt en intact. Het COA was makkelijk te controleren op de site van het lab." },
  ],
};
