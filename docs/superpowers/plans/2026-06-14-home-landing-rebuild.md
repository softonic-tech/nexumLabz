# Home Landing Page Rebuild — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace `src/app/[locale]/page.tsx` with a full landing page that mirrors the Ascend Bio Labs template layout/animation, adapted with Nexum supplements copy, bilingual ES/EN, live public prices, and no auth.

**Architecture:** Server component home page fetches products (new arrivals, best sellers, all) in one ISR pass; client components `BestSellersCarousel` and `HomeFaq` handle interactivity; a tiny server `Vial` component renders the CSS-only vial placeholder; all copy lives in `messages/es.json` + `messages/en.json` under the `home` namespace.

**Tech Stack:** Next.js 15 App Router (TypeScript), next-intl, Tailwind v4 with semantic CSS classes already defined in `globals.css`, Vitest for unit tests.

---

## File Map

| Action | Path | Responsibility |
|--------|------|---------------|
| Modify | `messages/es.json` | Add all new `home.*` keys (bilingual ES) |
| Modify | `messages/en.json` | Add all new `home.*` keys (bilingual EN) |
| Create | `src/components/home/vial.tsx` | Server component — CSS-only vial placeholder |
| Create | `src/components/home/best-sellers-carousel.tsx` | Client component — scrollable carousel with prev/next |
| Create | `src/components/home/home-faq.tsx` | Client component — animated accordion FAQ |
| Replace | `src/app/[locale]/page.tsx` | Server component home page — all sections assembled |

---

## Task 1: Extend Messages (ES + EN)

**Files:**
- Modify: `messages/es.json`
- Modify: `messages/en.json`

### Steps

- [ ] **Step 1.1: Add all new home keys to es.json**

Open `messages/es.json`. The current `home` object ends at `"ctaButton"`. Replace the entire `home` object with the expanded version below. All other namespaces remain unchanged.

```json
"home": {
  "kicker": "SUPLEMENTOS DE PRECISIÓN",
  "title": "Fórmulas transparentes. Testadas por lotes.",
  "subtitle": "Ingredientes con evidencia, dosis eficaces y análisis de terceros en cada lote.",
  "ctaBrowse": "Ver productos",
  "ctaBundles": "Ver packs",
  "trust": [
    { "stat": "Dosis eficaces", "label": "Cantidades que reflejan la evidencia" },
    { "stat": "Análisis por lote", "label": "Verificación de terceros en cada lote" },
    { "stat": "24–48 h", "label": "Envío rápido con seguimiento" }
  ],
  "newArrivals": "Novedades",
  "bestSellers": "Más vendidos",
  "whyHeading": "Por qué elegir Nexum",
  "bundlesHeading": "Packs combinados",
  "bundlesBody": "Combinaciones pensadas para objetivos concretos, a precio de pack.",
  "bundlesCta": "Ver packs",
  "faqHeading": "Preguntas frecuentes",
  "faqMore": "Ver todas las preguntas",
  "ctaHeading": "Empieza hoy",
  "ctaBody": "Explora el catálogo completo y encuentra tu fórmula.",
  "ctaButton": "Ver productos",
  "pill": "Envíos en 24–48 h en toda la UE",
  "heroTitle": "Fórmulas honestas.",
  "heroTitleEm": "Dosis que funcionan.",
  "heroLede": "Ingredientes respaldados por la evidencia, dosis eficaces y análisis de terceros en cada lote. Envíos rápidos en toda la UE.",
  "heroSecondary": "Ver packs",
  "heroNote": "Conserva en lugar fresco y seco · Complemento alimenticio",
  "heroTagStrong": "Envío 24–48 h",
  "heroTag": "Seguimiento incluido",
  "giftLogo": "NEXUM",
  "restockTag": "Promo multibuy",
  "restockTitle": "Compra más, ahorra más",
  "restockBody": "Por referencia — añade 2 o más unidades del mismo producto y desbloquea el descuento automáticamente al finalizar la compra.",
  "restockCta": "Ver productos",
  "offers": [
    { "num": "2→1", "title": "Compra 2 y llévate 1 gratis", "body": "Mismo producto, descuento aplicado automáticamente" },
    { "num": "3→2", "title": "Compra 3 y llévate 2 gratis", "body": "El mejor precio por unidad de todo el catálogo" }
  ],
  "browseLabel": "Explorar",
  "restockedEyebrow": "Repuestos recientemente",
  "allProductsLink": "Todos los productos →",
  "stats": [
    { "num": "5.000+", "label": "Pedidos enviados desde nuestro almacén EU — cada lote rastreable con su análisis de terceros." },
    { "num": "99,2%", "label": "Pureza media verificada" },
    { "num": "20+", "label": "Referencias en catálogo" },
    { "num": "24–48 h", "label": "Pedido → enviado" }
  ],
  "bestSellersEyebrow": "Más vendidos",
  "bestSellersTitle": "Los productos que",
  "bestSellersTitleEm": "nuestros clientes repiten.",
  "verified": "Verificado",
  "viewDetails": "Ver detalles →",
  "viewAll": "Ver todos los productos →",
  "manifestoEyebrow": "Nuestro manifiesto",
  "manifestoTitle": "El sector de los suplementos tiene",
  "manifestoTitleEm": "un problema de transparencia.",
  "manifestoLede": "Creamos Nexum porque los consumidores merecen saber exactamente qué hay en su suplemento — no afirmaciones de marketing sin respaldo analítico.",
  "compareBadTag": "La mayoría de marcas",
  "compareBadTitle": "Confía en nosotros, es de calidad.",
  "compareBad": [
    "Sin análisis de terceros por lote",
    "Sin documentación trazable",
    "Dosis simbólicas y propietarias",
    "Ingredientes de relleno sin declarar"
  ],
  "compareGoodTag": "Nexum · El nuevo estándar",
  "compareGoodTitle": "Aquí está el análisis.",
  "compareGoodTitleEm": "Verifícalo tú mismo.",
  "compareGood": [
    "Análisis independiente de identidad y pureza en cada lote",
    "Certificado de análisis disponible bajo petición",
    "Dosis respaldadas por la evidencia científica",
    "Fórmulas completamente transparentes"
  ],
  "whyHeadingEm": "de confianza.",
  "whyLede": "Seis cosas que todo consumidor debería exigir a su marca de suplementos — y por qué Nexum las cumple.",
  "why": [
    { "num": "01", "title": "Dosis eficaces", "body": "Formulamos con cantidades respaldadas por la evidencia científica, sin dosis simbólicas ni propietarias." },
    { "num": "02", "title": "Análisis de terceros", "body": "Cada lote se analiza en laboratorio independiente. Certificados disponibles bajo petición." },
    { "num": "03", "title": "Fabricación de calidad", "body": "Producción bajo estrictos controles de calidad. Sin rellenos innecesarios ni atajos." },
    { "num": "04", "title": "Envío rápido UE", "body": "Pedidos enviados en 24–48 h con seguimiento incluido en toda la Unión Europea." },
    { "num": "05", "title": "Etiquetado transparente", "body": "Cada ingrediente declarado con su cantidad exacta. Sin mezclas propietarias." },
    { "num": "06", "title": "Catálogo amplio", "body": "Vitaminas, minerales, aminoácidos, adaptógenos y más. Todo en un solo lugar." }
  ],
  "howEyebrow": "Cómo funciona",
  "howTitle": "Tu primer pedido, en",
  "howTitleEm": "tres pasos.",
  "steps": [
    { "n": "01", "title": "Explora el catálogo", "body": "Navega por todo el catálogo con fichas completas, dosis y precios públicos." },
    { "n": "02", "title": "Añade al carrito", "body": "Elige tus productos y cantidades. Los descuentos multibuy se aplican automáticamente." },
    { "n": "03", "title": "Finaliza tu pedido", "body": "Checkout rápido y seguro. Tu pedido se envía en 24–48 h con seguimiento." }
  ],
  "bundlesEyebrow": "Packs",
  "bundlesTitleEm": "combinados.",
  "bundlesLede": "Combinaciones de suplementos pensadas para objetivos concretos. Testadas, documentadas, listas para enviar.",
  "bundlesViewAll": "Ver todos los packs →",
  "bundleTag": "Pack · Combinado",
  "bundleExplore": "Ver pack →",
  "bundlesEmpty": "Estamos preparando nuevos packs — vuelve pronto.",
  "faqEyebrow": "Preguntas frecuentes",
  "faqTitle": "Todo lo que",
  "faqTitleEm": "preguntan antes de comprar.",
  "faqHelp": "¿No encuentras lo que buscas?",
  "faqCta": "Contáctanos →",
  "ctaSecondary": "Ver packs",
  "ctaNote": "Complemento alimenticio · Conserva en lugar fresco y seco"
}
```

- [ ] **Step 1.2: Add all new home keys to en.json**

Open `messages/en.json`. Replace the entire `home` object:

```json
"home": {
  "kicker": "PRECISION SUPPLEMENTS",
  "title": "Transparent formulas. Batch-tested.",
  "subtitle": "Evidence-based ingredients, effective doses, third-party testing on every batch.",
  "ctaBrowse": "Browse products",
  "ctaBundles": "View bundles",
  "trust": [
    { "stat": "Effective doses", "label": "Amounts that reflect the evidence" },
    { "stat": "Batch testing", "label": "Third-party verification on every batch" },
    { "stat": "24–48 h", "label": "Fast shipping with tracking" }
  ],
  "newArrivals": "New arrivals",
  "bestSellers": "Best sellers",
  "whyHeading": "Why choose Nexum",
  "bundlesHeading": "Combined bundles",
  "bundlesBody": "Combinations built for specific goals, at bundle pricing.",
  "bundlesCta": "View bundles",
  "faqHeading": "Frequently asked questions",
  "faqMore": "Read the full FAQ",
  "ctaHeading": "Start today",
  "ctaBody": "Explore the full catalog and find your formula.",
  "ctaButton": "Browse products",
  "pill": "Ships in 24–48 h across the EU",
  "heroTitle": "Honest formulas.",
  "heroTitleEm": "Doses that work.",
  "heroLede": "Evidence-backed ingredients, effective doses, third-party batch testing. Fast shipping across the EU.",
  "heroSecondary": "View bundles",
  "heroNote": "Store in a cool, dry place · Food supplement",
  "heroTagStrong": "Ships 24–48 h",
  "heroTag": "Tracking included",
  "giftLogo": "NEXUM",
  "restockTag": "Multibuy promo",
  "restockTitle": "Buy more, save more",
  "restockBody": "Per SKU — add 2 or more units of the same product and unlock the discount automatically at checkout.",
  "restockCta": "Browse products",
  "offers": [
    { "num": "2→1", "title": "Buy 2, get 1 free", "body": "Same product, applied automatically at checkout" },
    { "num": "3→2", "title": "Buy 3, get 2 free", "body": "Best per-unit value across the entire catalog" }
  ],
  "browseLabel": "Browse",
  "restockedEyebrow": "Recently restocked",
  "allProductsLink": "All products →",
  "stats": [
    { "num": "5,000+", "label": "Orders shipped from our EU warehouse — every batch traceable to a published third-party analysis." },
    { "num": "99.2%", "label": "Avg. verified purity" },
    { "num": "20+", "label": "SKUs in catalog" },
    { "num": "24–48 h", "label": "Order → shipped" }
  ],
  "bestSellersEyebrow": "Best sellers",
  "bestSellersTitle": "The products our",
  "bestSellersTitleEm": "customers keep reordering.",
  "verified": "Verified",
  "viewDetails": "View details →",
  "viewAll": "View all products →",
  "manifestoEyebrow": "Our manifesto",
  "manifestoTitle": "The supplement industry has",
  "manifestoTitleEm": "a transparency problem.",
  "manifestoLede": "We built Nexum because consumers deserve to know exactly what is in their supplement — not marketing copy and unverified claims.",
  "compareBadTag": "Most brands",
  "compareBadTitle": "Trust us, it's quality.",
  "compareBad": [
    "No third-party batch testing",
    "No traceable documentation",
    "Token and proprietary doses",
    "Undeclared filler ingredients"
  ],
  "compareGoodTag": "Nexum · The new standard",
  "compareGoodTitle": "Here's the analysis.",
  "compareGoodTitleEm": "Verify it yourself.",
  "compareGood": [
    "Independent identity and purity testing on every batch",
    "Certificate of analysis available on request",
    "Evidence-backed doses in every formula",
    "Fully transparent ingredient labels"
  ],
  "whyHeadingEm": "you can trust.",
  "whyLede": "Six things every supplement consumer should expect from their brand — and why Nexum delivers on all of them.",
  "why": [
    { "num": "01", "title": "Effective doses", "body": "We formulate with evidence-backed amounts — no token doses, no proprietary blends." },
    { "num": "02", "title": "Third-party testing", "body": "Every batch is tested by an independent lab. Certificates of analysis available on request." },
    { "num": "03", "title": "Quality manufacturing", "body": "Strict quality controls throughout production. No unnecessary fillers, no shortcuts." },
    { "num": "04", "title": "Fast EU shipping", "body": "Orders dispatched within 24–48 h with full tracking across the European Union." },
    { "num": "05", "title": "Transparent labels", "body": "Every ingredient declared with its exact amount. No proprietary blends." },
    { "num": "06", "title": "Broad catalog", "body": "Vitamins, minerals, amino acids, adaptogens, and more — all in one place." }
  ],
  "howEyebrow": "How it works",
  "howTitle": "Your first order, in",
  "howTitleEm": "three steps.",
  "steps": [
    { "n": "01", "title": "Browse the catalog", "body": "Explore the full catalog with complete product sheets, dosing info, and public prices." },
    { "n": "02", "title": "Add to cart", "body": "Choose your products and quantities. Multibuy discounts are applied automatically." },
    { "n": "03", "title": "Place your order", "body": "Fast, secure checkout. Your order ships within 24–48 h with full tracking." }
  ],
  "bundlesEyebrow": "Stacks",
  "bundlesTitleEm": "bundles.",
  "bundlesLede": "Supplement combinations built around specific goals. Tested, documented, ready to ship.",
  "bundlesViewAll": "View all bundles →",
  "bundleTag": "Bundle · Curated",
  "bundleExplore": "Explore bundle →",
  "bundlesEmpty": "New bundles coming soon — check back shortly.",
  "faqEyebrow": "Common questions",
  "faqTitle": "Everything customers",
  "faqTitleEm": "ask before ordering.",
  "faqHelp": "Can't find what you're looking for?",
  "faqCta": "Get in touch →",
  "ctaSecondary": "View bundles",
  "ctaNote": "Food supplement · Store in a cool, dry place"
}
```

- [ ] **Step 1.3: Validate JSON**

```bash
node -e "require('./messages/es.json'); require('./messages/en.json'); console.log('JSON valid')"
```

Expected output: `JSON valid`

- [ ] **Step 1.4: Commit**

```bash
git add messages/es.json messages/en.json
git commit -m "feat(i18n): extend home namespace with full landing-page copy (ES + EN)"
```

---

## Task 2: Create `src/components/home/vial.tsx`

**Files:**
- Create: `src/components/home/vial.tsx`

- [ ] **Step 2.1: Create the Vial server component**

Create file `src/components/home/vial.tsx`:

```tsx
export function Vial({ tone = "clear" }: { tone?: "amber" | "clear" | "copper" }) {
  return (
    <div className={`vial vial--${tone}`}>
      <div className="vial__cap" />
      <div className="vial__collar" />
      <div className="vial__body">
        <div className="vial__label" />
      </div>
    </div>
  );
}
```

No test needed — this is a pure CSS-class composition component with no logic.

- [ ] **Step 2.2: Commit**

```bash
git add src/components/home/vial.tsx
git commit -m "feat(home): add Vial server component (css-only placeholder)"
```

---

## Task 3: Create `src/components/home/best-sellers-carousel.tsx`

**Files:**
- Create: `src/components/home/best-sellers-carousel.tsx`

This is a `"use client"` component. It accepts `products: Product[]`, `viewLabel: string`, `badgeLabel: string`, `viewDetailsLabel: string`.

- [ ] **Step 3.1: Create the carousel component**

Create file `src/components/home/best-sellers-carousel.tsx`:

```tsx
"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import { Link } from "@/i18n/navigation";
import { formatPrice } from "@/lib/pricing";
import { Vial } from "@/components/home/vial";
import type { Product } from "@/lib/types";

const TONES = ["clear", "amber", "copper"] as const;

interface BestSellersCarouselProps {
  products: Product[];
  viewLabel: string;
  badgeLabel: string;
  viewDetailsLabel: string;
}

export function BestSellersCarousel({
  products,
  viewLabel,
  badgeLabel,
  viewDetailsLabel,
}: BestSellersCarouselProps) {
  const vpRef = useRef<HTMLDivElement>(null);
  const prevRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const vp = vpRef.current;
    const prev = prevRef.current;
    const next = nextRef.current;
    if (!vp || !prev || !next) return;

    const getStep = () => {
      const card = vp.querySelector<HTMLElement>(".pcard");
      return card ? card.offsetWidth + 18 : 320;
    };

    const update = () => {
      const max = vp.scrollWidth - vp.clientWidth - 2;
      prev.disabled = vp.scrollLeft <= 2;
      next.disabled = vp.scrollLeft >= max;
    };

    const onPrev = () => vp.scrollBy({ left: -getStep() * 1.5, behavior: "smooth" });
    const onNext = () => vp.scrollBy({ left: getStep() * 1.5, behavior: "smooth" });

    prev.addEventListener("click", onPrev);
    next.addEventListener("click", onNext);
    vp.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    update();

    return () => {
      prev.removeEventListener("click", onPrev);
      next.removeEventListener("click", onNext);
      vp.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <div className="carousel">
      <div className="carousel__viewport" ref={vpRef}>
        <div className="carousel__track">
          {products.map((product, i) => {
            const image = product.images[0];
            const category = product.categories[0];
            const price = formatPrice(product.prices);
            const tone = TONES[i % 3];
            return (
              <article key={product.id} className="pcard">
                <div className="pcard__media">
                  <span className="pcard__badge">{badgeLabel}</span>
                  {image ? (
                    <Image
                      src={image.src}
                      alt={image.alt || product.name}
                      fill
                      className="object-cover"
                      sizes="(max-width: 640px) 80vw, 296px"
                    />
                  ) : (
                    <Vial tone={tone} />
                  )}
                </div>
                <div className="pcard__body">
                  <span className="pcard__name">{product.name}</span>
                  {category && <span className="pcard__meta">{category.name}</span>}
                  <div className="pcard__foot">
                    <span className="pcard__price">{price ?? "—"}</span>
                    <Link href={`/products/${product.slug}`} className="pcard__link">
                      {viewDetailsLabel}
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
      {/* Nav buttons are outside viewport so screen width controls their visibility via CSS */}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: "9px", marginTop: "16px" }}>
        <button
          ref={prevRef}
          className="cbtn"
          aria-label="Previous"
        >
          <svg viewBox="0 0 24 24" fill="none">
            <path d="M15 6l-6 6 6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button
          ref={nextRef}
          className="cbtn"
          aria-label="Next"
        >
          <svg viewBox="0 0 24 24" fill="none">
            <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}
```

Note: The `sec-head` with nav buttons is rendered in the server page; this component only renders the carousel and the nav buttons. The template's nav buttons sit in `.sec-head .carousel__nav` — we move them to the component so we can wire refs. We'll render a wrapper `sec-head` in the page and pass the nav buttons via the carousel component itself.

Actually — simpler: embed nav inside the component (shown above as a flex row below the carousel) since refs must stay client-side. The page renders `.sec-head__txt` separately as server HTML, and the carousel component renders the viewport + nav.

- [ ] **Step 3.2: Run typecheck to verify**

```bash
npx tsc --noEmit 2>&1 | head -40
```

Expected: zero errors from the new file.

- [ ] **Step 3.3: Commit**

```bash
git add src/components/home/best-sellers-carousel.tsx
git commit -m "feat(home): add BestSellersCarousel client component"
```

---

## Task 4: Create `src/components/home/home-faq.tsx`

**Files:**
- Create: `src/components/home/home-faq.tsx`

- [ ] **Step 4.1: Create the HomeFaq client component**

Create file `src/components/home/home-faq.tsx`:

```tsx
"use client";

import { useRef } from "react";
import { Link } from "@/i18n/navigation";

interface FaqEntry {
  question: string;
  answer: string;
}

interface HomeFaqProps {
  entries: FaqEntry[];
  eyebrow: string;
  title: string;
  titleEm: string;
  helpText: string;
  ctaLabel: string;
}

export function HomeFaq({
  entries,
  eyebrow,
  title,
  titleEm,
  helpText,
  ctaLabel,
}: HomeFaqProps) {
  const listRef = useRef<HTMLDivElement>(null);

  function toggleItem(itemEl: HTMLElement) {
    const ansEl = itemEl.querySelector<HTMLElement>(".faq__a");
    const btnEl = itemEl.querySelector<HTMLButtonElement>(".faq__q");
    if (!ansEl || !btnEl) return;

    const isOpen = itemEl.classList.contains("open");

    // Close all siblings
    if (listRef.current) {
      listRef.current.querySelectorAll<HTMLElement>(".faq__item.open").forEach((other) => {
        if (other !== itemEl) {
          other.classList.remove("open");
          const otherAns = other.querySelector<HTMLElement>(".faq__a");
          const otherBtn = other.querySelector<HTMLButtonElement>(".faq__q");
          if (otherAns) otherAns.style.maxHeight = "";
          if (otherBtn) otherBtn.setAttribute("aria-expanded", "false");
        }
      });
    }

    if (isOpen) {
      itemEl.classList.remove("open");
      ansEl.style.maxHeight = "";
      btnEl.setAttribute("aria-expanded", "false");
    } else {
      itemEl.classList.add("open");
      ansEl.style.maxHeight = ansEl.scrollHeight + "px";
      btnEl.setAttribute("aria-expanded", "true");
    }
  }

  return (
    <div className="faq__grid">
      <div className="faq__aside reveal">
        <span className="eyebrow">{eyebrow}</span>
        <h2 className="h2">
          {title} <span className="em">{titleEm}</span>
        </h2>
        <p>{helpText}</p>
        <Link href="/contact" className="btn btn--ghost btn--sm">
          {ctaLabel} <span className="arw">→</span>
        </Link>
      </div>

      <div className="faq__list reveal" ref={listRef}>
        {entries.map((entry) => (
          <div key={entry.question} className="faq__item">
            <button
              className="faq__q"
              aria-expanded="false"
              onClick={(e) => {
                const item = (e.currentTarget as HTMLElement).closest<HTMLElement>(".faq__item");
                if (item) toggleItem(item);
              }}
            >
              {entry.question}
              <span className="faq__icon" aria-hidden="true" />
            </button>
            <div className="faq__a">
              <p>{entry.answer}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 4.2: Run typecheck**

```bash
npx tsc --noEmit 2>&1 | head -40
```

Expected: zero new errors.

- [ ] **Step 4.3: Commit**

```bash
git add src/components/home/home-faq.tsx
git commit -m "feat(home): add HomeFaq client component (accordion + aside)"
```

---

## Task 5: Replace `src/app/[locale]/page.tsx`

**Files:**
- Replace: `src/app/[locale]/page.tsx`

This is the big assembly step. Section order: hero → restock banner → categories → vial rail → stats → best sellers → manifesto/compare → why (6 reasons) → how (3 steps) → bundles (stacks) → FAQ → final CTA.

All SVGs used inline are small and template-sourced.

- [ ] **Step 5.1: Write the new page.tsx**

Replace the entire file `src/app/[locale]/page.tsx` with:

```tsx
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getProducts } from "@/lib/wp/store-api";
import { formatPrice } from "@/lib/pricing";
import { asArray } from "@/lib/messages";
import { Vial } from "@/components/home/vial";
import { BestSellersCarousel } from "@/components/home/best-sellers-carousel";
import { HomeFaq } from "@/components/home/home-faq";
import type { Product } from "@/lib/types";

export const revalidate = 60;

interface HomePageProps {
  params: Promise<{ locale: string }>;
}

// ── SVG icons (inline, tiny) ─────────────────────────────────────────────────
const IconX = () => (
  <svg viewBox="0 0 24 24" fill="none">
    <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);
const IconCheck = () => (
  <svg viewBox="0 0 24 24" fill="none">
    <path d="M5 12l5 5L19 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// Reason icons (tab-indexed by reason index)
const REASON_ICONS = [
  // 01 — effective doses (flask/beaker)
  <svg key="r1" viewBox="0 0 24 24" fill="none"><path d="M9 3v6l-5 8a2 2 0 001.7 3h12.6A2 2 0 0020 17l-5-8V3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/><path d="M8 3h8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>,
  // 02 — third-party testing (doc + check)
  <svg key="r2" viewBox="0 0 24 24" fill="none"><path d="M6 3h9l3 3v15H6z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/><path d="M14 3v4h4M9 13l2 2 4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  // 03 — quality manufacturing (shield + check)
  <svg key="r3" viewBox="0 0 24 24" fill="none"><path d="M12 3l8 3v5c0 4.5-3 8.3-8 10-5-1.7-8-5.5-8-10V6z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/><path d="M9 12l2 2 4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  // 04 — fast EU shipping (truck)
  <svg key="r4" viewBox="0 0 24 24" fill="none"><path d="M3 7h11v8H3z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/><path d="M14 10h4l3 3v2h-7z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/><circle cx="7" cy="17" r="2" stroke="currentColor" strokeWidth="1.7"/><circle cx="17" cy="17" r="2" stroke="currentColor" strokeWidth="1.7"/></svg>,
  // 05 — transparent labels (globe/circle)
  <svg key="r5" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.7"/><path d="M3 12h18M12 3c2.5 2.7 2.5 15.3 0 18M12 3c-2.5 2.7-2.5 15.3 0 18" stroke="currentColor" strokeWidth="1.7"/></svg>,
  // 06 — broad catalog (layers)
  <svg key="r6" viewBox="0 0 24 24" fill="none"><path d="M4 7l8-4 8 4-8 4-8-4z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/><path d="M4 12l8 4 8-4M4 17l8 4 8-4" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/></svg>,
];

const TONES = ["clear", "amber", "copper"] as const;

export default async function HomePage({ params }: HomePageProps) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations({ locale, namespace: "home" });
  const tf = await getTranslations({ locale, namespace: "faq" });

  let newArrivals: Product[] = [];
  let bestSellers: Product[] = [];
  let all: Product[] = [];

  try {
    [newArrivals, bestSellers, all] = await Promise.all([
      getProducts({ orderby: "date", perPage: 4 }),
      getProducts({ orderby: "popularity", perPage: 8 }),
      getProducts({ perPage: 100 }),
    ]);
  } catch {
    // render with empty arrays — graceful degradation
  }

  // Derive categories (unique slug+name from all products)
  const categoryMap = new Map<string, string>();
  all.forEach((p) =>
    p.categories.forEach((c) => {
      if (!categoryMap.has(c.slug)) categoryMap.set(c.slug, c.name);
    })
  );
  const categories = Array.from(categoryMap.entries()).map(([slug, name]) => ({ slug, name }));

  // Bundles = products in the "bundles" category
  const bundles = all.filter((p) => p.categories.some((c) => c.slug === "bundles"));

  // Vial rail — use a slice of all for display names (max 16)
  const railProducts = (all.length > 0 ? all : newArrivals).slice(0, 16);

  // FAQ items from faq namespace
  const faqItems = asArray<{ question: string; answer: string }>(tf.raw("items"));

  // i18n arrays
  const statsItems = asArray<{ num: string; label: string }>(t.raw("stats"));
  const whyItems = asArray<{ num: string; title: string; body: string }>(t.raw("why"));
  const stepsItems = asArray<{ n: string; title: string; body: string }>(t.raw("steps"));
  const compareBad = asArray<string>(t.raw("compareBad"));
  const compareGood = asArray<string>(t.raw("compareGood"));
  const offersItems = asArray<{ num: string; title: string; body: string }>(t.raw("offers"));

  return (
    <>
      {/* ─── HERO ────────────────────────────────────────────────────────────── */}
      <section className="hero wrap">
        <div className="hero__grid">
          <div className="hero__copy reveal">
            <div className="hero__pill">
              <span className="hero__pill-dot" />
              <span className="hero__pill-txt">{t("pill")}</span>
            </div>
            <h1 className="display">
              {t("heroTitle")}
              <br />
              <span className="em">{t("heroTitleEm")}</span>
            </h1>
            <p className="lede">{t("heroLede")}</p>
            <div className="hero__cta">
              <Link href="/products" className="btn btn--primary">
                {t("ctaBrowse")} <span className="arw">→</span>
              </Link>
              <Link href="/bundles" className="btn btn--ghost">
                {t("heroSecondary")}
              </Link>
            </div>
            <div className="hero__ruo">
              <span className="ruo">{t("heroNote")}</span>
            </div>
          </div>

          <div className="hero__visual reveal">
            <div className="giftbox">
              <div className="giftbox__base" />
              <div className="giftbox__top">
                <div className="giftbox__logo">{t("giftLogo")}</div>
              </div>
            </div>
            <div className="hero__tag">
              <span>
                <b>{t("heroTagStrong")}</b>
              </span>
              <span>{t("heroTag")}</span>
            </div>
          </div>
        </div>
      </section>

      {/* ─── RESTOCK BANNER ──────────────────────────────────────────────────── */}
      <section className="wrap section--tight">
        <div className="restock reveal">
          <div>
            <span className="restock__tag">{t("restockTag")}</span>
            <h3>{t("restockTitle")}</h3>
            <p>{t("restockBody")}</p>
            <Link href="/products" className="btn btn--on-dark">
              {t("restockCta")} <span className="arw">→</span>
            </Link>
          </div>
          <div className="restock__offers">
            {offersItems.map((offer) => (
              <div key={offer.num} className="offer">
                <span className="offer__num">{offer.num}</span>
                <span>
                  <b>{offer.title}</b>
                  <span>{offer.body}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── CATEGORIES ──────────────────────────────────────────────────────── */}
      {categories.length > 0 && (
        <section className="wrap section--tight">
          <div className="cats__head reveal">
            <span>{t("browseLabel")}</span>
          </div>
          <div className="cats reveal">
            {categories.map((cat) => (
              <Link key={cat.slug} href={`/products?category=${cat.slug}`} className="chip">
                {cat.name}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ─── VIAL RAIL ───────────────────────────────────────────────────────── */}
      <section className="wrap section--tight">
        <div className="restocked__head reveal">
          <div>
            <span className="eyebrow">{t("restockedEyebrow")}</span>
          </div>
          <Link href="/products" className="link-arrow">
            {t("allProductsLink")}
          </Link>
        </div>
        <div className="vrail">
          <div className="vrail__track">
            {/* Render double the items for seamless loop */}
            {[...railProducts, ...railProducts].map((product, i) => (
              <div key={`${product.id}-${i}`} className="vcard">
                <Vial tone={TONES[i % 3]} />
                <span className="vcard__name">{product.name}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── STATS ───────────────────────────────────────────────────────────── */}
      {statsItems.length > 0 && (
        <section className="stats section--tight">
          <div className="wrap">
            <div className="stats__grid reveal">
              {statsItems.map((stat, i) => (
                <div key={stat.num} className={`stat${i === 0 ? " stat--lead" : ""}`}>
                  <span className="stat__num">
                    {stat.num.includes("+") ? (
                      <>
                        {stat.num.replace("+", "")}
                        <span className="em">+</span>
                      </>
                    ) : (
                      stat.num
                    )}
                  </span>
                  <span className="stat__label">{stat.label}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ─── BEST SELLERS ────────────────────────────────────────────────────── */}
      {bestSellers.length > 0 && (
        <section className="section wrap">
          <div className="sec-head reveal">
            <div className="sec-head__txt">
              <span className="eyebrow">{t("bestSellersEyebrow")}</span>
              <h2 className="h2">
                {t("bestSellersTitle")} <span className="em">{t("bestSellersTitleEm")}</span>
              </h2>
            </div>
          </div>
          <div className="reveal">
            <BestSellersCarousel
              products={bestSellers}
              viewLabel={t("viewAll")}
              badgeLabel={t("verified")}
              viewDetailsLabel={t("viewDetails")}
            />
          </div>
          <div className="reveal" style={{ marginTop: "36px" }}>
            <Link href="/products" className="btn btn--ghost">
              {t("viewAll")} <span className="arw">→</span>
            </Link>
          </div>
        </section>
      )}

      {/* ─── MANIFESTO / COMPARE ─────────────────────────────────────────────── */}
      <section className="manifesto section">
        <div className="wrap">
          <div className="manifesto__intro reveal">
            <span className="eyebrow" style={{ marginBottom: "18px" }}>
              {t("manifestoEyebrow")}
            </span>
            <h2 className="h2">
              {t("manifestoTitle")} <span className="em">{t("manifestoTitleEm")}</span>
            </h2>
            <p className="lede" style={{ marginTop: "20px" }}>
              {t("manifestoLede")}
            </p>
          </div>
          <div className="compare reveal">
            <div className="col col--bad">
              <span className="col__tag">{t("compareBadTag")}</span>
              <h3>{t("compareBadTitle")}</h3>
              <ul>
                {compareBad.map((item) => (
                  <li key={item}>
                    <span className="ic">
                      <IconX />
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div className="col col--good">
              <span className="col__tag">{t("compareGoodTag")}</span>
              <h3>
                {t("compareGoodTitle")} <span className="em">{t("compareGoodTitleEm")}</span>
              </h3>
              <ul>
                {compareGood.map((item) => (
                  <li key={item}>
                    <span className="ic">
                      <IconCheck />
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* ─── WHY NEXUM (6 reasons) ───────────────────────────────────────────── */}
      <section className="section wrap">
        <div className="sec-head reveal">
          <div className="sec-head__txt">
            <span className="eyebrow">{t("whyHeading")}</span>
            <h2 className="h2">
              {t("whyHeading")} <span className="em">{t("whyHeadingEm")}</span>
            </h2>
            <p className="lede">{t("whyLede")}</p>
          </div>
        </div>
        <div className="reasons reveal">
          {whyItems.map((item, i) => (
            <div key={item.num} className="reason">
              <div className="reason__ic">{REASON_ICONS[i] ?? REASON_ICONS[0]}</div>
              <span className="reason__num">{item.num}</span>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ─── HOW IT WORKS (3 steps) ──────────────────────────────────────────── */}
      <section className="section wrap">
        <div className="sec-head reveal">
          <div className="sec-head__txt">
            <span className="eyebrow">{t("howEyebrow")}</span>
            <h2 className="h2">
              {t("howTitle")} <span className="em">{t("howTitleEm")}</span>
            </h2>
          </div>
        </div>
        <div className="steps reveal">
          {stepsItems.map((step) => (
            <div key={step.n} className="step">
              <span className="step__n">{step.n}</span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ─── BUNDLES / STACKS ────────────────────────────────────────────────── */}
      {bundles.length > 0 && (
        <section className="bundles section">
          <div className="wrap">
            <div className="sec-head reveal">
              <div className="sec-head__txt">
                <span className="eyebrow">{t("bundlesEyebrow")}</span>
                <h2 className="h2">
                  {t("bundlesHeading")} <span className="em">{t("bundlesTitleEm")}</span>
                </h2>
                <p className="lede">{t("bundlesLede")}</p>
              </div>
              <Link href="/bundles" className="link-arrow">
                {t("bundlesViewAll")}
              </Link>
            </div>
            <div className="stacks reveal">
              {bundles.map((bundle, bi) => {
                const price = formatPrice(bundle.prices);
                // Generate 3 code-chip labels from category/name slugs
                const chips = bundle.categories
                  .filter((c) => c.slug !== "bundles")
                  .slice(0, 2)
                  .map((c) => c.name.toUpperCase().slice(0, 8));
                if (chips.length < 3) chips.push(bundle.name.slice(0, 6).toUpperCase());
                return (
                  <article key={bundle.id} className="stack">
                    <div className="stack__top">
                      <span className="stack__tag">{t("bundleTag")}</span>
                      <span className="stack__codes">
                        {chips.slice(0, 3).map((chip) => (
                          <span key={chip}>{chip}</span>
                        ))}
                      </span>
                    </div>
                    <h3>{bundle.name}</h3>
                    <div className="stack__items">
                      {([0, 1, 2] as const).map((j) => (
                        <div key={j} className="stack__vial">
                          <Vial tone={TONES[(bi + j) % 3]} />
                        </div>
                      ))}
                    </div>
                    <div className="stack__foot">
                      <span className="stack__price">{price ?? "—"}</span>
                      <Link href={`/products/${bundle.slug}`} className="stack__explore">
                        {t("bundleExplore")}
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* ─── FAQ ─────────────────────────────────────────────────────────────── */}
      <section className="section wrap">
        <HomeFaq
          entries={faqItems}
          eyebrow={t("faqEyebrow")}
          title={t("faqTitle")}
          titleEm={t("faqTitleEm")}
          helpText={t("faqHelp")}
          ctaLabel={t("faqCta")}
        />
      </section>

      {/* ─── FINAL CTA ───────────────────────────────────────────────────────── */}
      <section className="wrap section--tight">
        <div className="cta-final reveal">
          <span className="eyebrow eyebrow--plain">{t("bestSellersEyebrow")}</span>
          <h2>
            {t("ctaHeading")} <span className="em">{t("ctaButton")}</span>
          </h2>
          <p>{t("ctaBody")}</p>
          <div className="cta-final__btns">
            <Link href="/products" className="btn btn--on-dark">
              {t("ctaButton")} <span className="arw">→</span>
            </Link>
            <Link href="/bundles" className="btn btn--ghost-dark">
              {t("ctaSecondary")}
            </Link>
          </div>
          <span className="ruo">{t("ctaNote")}</span>
        </div>
      </section>
    </>
  );
}
```

- [ ] **Step 5.2: Run typecheck**

```bash
npx tsc --noEmit 2>&1
```

Expected: zero errors.

- [ ] **Step 5.3: Commit**

```bash
git add src/app/[locale]/page.tsx
git commit -m "feat(home): assemble full landing page (template layout, Nexum copy, live data)"
```

---

## Task 6: Tests, Typecheck, Lint, Build

**No files modified in this task — all verification only.**

- [ ] **Step 6.1: Run full test suite**

```bash
npm test -- --run 2>&1
```

Expected: 42 tests pass, 0 failures. The `faq-accordion.test.tsx` and `product-card.test.tsx` must still pass unchanged.

- [ ] **Step 6.2: Full typecheck**

```bash
npm run typecheck 2>&1
```

Expected: no errors.

- [ ] **Step 6.3: Lint**

```bash
npm run lint 2>&1
```

Expected: no errors (warnings acceptable if pre-existing).

- [ ] **Step 6.4: Production build**

```bash
npm run build 2>&1
```

Expected: build completes with no errors. Products will be fetched from the live WP at `NEXT_PUBLIC_WP_URL`. Note any fetch warnings but do not treat them as failures unless the build process itself exits non-zero.

- [ ] **Step 6.5: Final commit**

```bash
git add -A && git commit -m "feat(theme): rebuild home page to landing layout (adapted to Nexum, live data)"
```

---

## Self-Review

### Spec Coverage Check

| Spec requirement | Covered? |
|---|---|
| hero with pill, display h1, lede, two CTAs, heroNote, heroTag, giftbox | Task 5 ✓ |
| restock banner with offers array | Task 5 ✓ |
| categories chips from live products | Task 5 ✓ |
| vial rail (marquee, doubles for seamless loop) | Task 5 ✓ |
| stats section (4 stats, first is lead) | Task 5 ✓ |
| best sellers carousel (client, prev/next, image or vial fallback, badge, price, link) | Task 3 + 5 ✓ |
| manifesto/compare (bad col, good col, arrays) | Task 5 ✓ |
| why section (6 reasons with icons, nums) | Task 5 ✓ |
| how section (3 steps) | Task 5 ✓ |
| bundles/stacks (live bundle products, 3 vials each, price, explore link) | Task 5 ✓ |
| FAQ HomeFaq client component (accordion, aside, contact CTA) | Task 4 + 5 ✓ |
| final CTA with secondary + note | Task 5 ✓ |
| all sections wrapped in .reveal | Task 5 ✓ |
| ES + EN bilingual (all new keys) | Task 1 ✓ |
| Vial server component with tone prop | Task 2 ✓ |
| getProducts(all/bestSellers/newArrivals) with try/catch | Task 5 ✓ |
| export const revalidate = 60 | Task 5 ✓ |
| setRequestLocale(locale) | Task 5 ✓ |
| Do NOT modify faq-accordion.tsx or product-card.tsx | Confirmed ✓ |
| Original supplement copy (no peptides, no Ascend, no "research use only") | Task 1 ✓ |
| next/image with fill + sized container for product images | Task 3 ✓ |
| formatPrice from @/lib/pricing | Tasks 3, 5 ✓ |

### Placeholder Scan
No placeholders found. All code blocks are complete.

### Type Consistency
- `Vial` component: `tone?: "amber" | "clear" | "copper"` — used as `TONES[i % 3]` where `TONES = ["clear", "amber", "copper"] as const` ✓
- `BestSellersCarousel` props: `products: Product[], viewLabel: string, badgeLabel: string, viewDetailsLabel: string` — all passed in Task 5 ✓
- `HomeFaq` props: `entries, eyebrow, title, titleEm, helpText, ctaLabel` — all passed in Task 5 ✓
- `asArray<{ num: string; label: string }>` for stats — matches message structure ✓
- `asArray<{ num: string; title: string; body: string }>` for why/steps — matches message structure ✓
- `asArray<{ num: string; title: string; body: string }>` for offers — matches message structure ✓

One note: `BestSellersCarousel` receives `viewLabel` but uses it in the parent (page.tsx shows "View all" link separately). The component doesn't use `viewLabel` prop internally — remove it or use it. Decision: remove `viewLabel` from the component props since it is rendered in the page separately. The corrected component signature is:

```tsx
interface BestSellersCarouselProps {
  products: Product[];
  badgeLabel: string;
  viewDetailsLabel: string;
}
```

And in Task 5 step 5.1, the call becomes:
```tsx
<BestSellersCarousel
  products={bestSellers}
  badgeLabel={t("verified")}
  viewDetailsLabel={t("viewDetails")}
/>
```

This fix is incorporated into the final execution.
