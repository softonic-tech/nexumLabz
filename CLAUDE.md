# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Nexum Labs — headless e-commerce storefront for research-grade peptides. Next.js 15 (App Router, TypeScript, Tailwind v4) frontend; an existing WordPress + WooCommerce install is the backend (products, cart, orders, payments).

- **Spec:** `docs/superpowers/specs/2026-06-11-nexumlabs-design.md`
- **Implementation plan:** `docs/superpowers/plans/2026-06-11-nexumlabs-storefront.md` — TDD tasks with complete code. When implementing, follow the plan task-by-task; deviations must be justified and noted.

## Commands

```bash
npm run dev          # dev server (http://localhost:3000)
npm test             # all unit/integration tests (Vitest)
npm test -- src/lib/pricing.test.ts   # single test file
npm run test:watch   # watch mode
npm run typecheck    # tsc --noEmit
npm run build        # production build (performs ISR fetches — needs NEXT_PUBLIC_WP_URL)
npm run e2e          # Playwright (needs staging WP + E2E_USER/E2E_PASS env vars)
```

Env setup: `cp .env.local.example .env.local`, fill in the staging WP URL. Tests get a deterministic `NEXT_PUBLIC_WP_URL=https://wp.test` from `vitest.setup.ts`.

## Architecture (the parts that span multiple files)

```
Browser ── Next.js (this repo) ── WordPress/WooCommerce (separate install)
              │                        │
              │  Store API (products, ISR-cached, tag "products")
              │  CoCart (cart sessions; key in nexum_cart_key cookie)
              │  JWT auth (token in httpOnly nexum_token cookie)
              │
              └─ checkout = REDIRECT to {WP}/checkout/?cocart-load-cart={key}
```

**Gated pricing is the core invariant.** Guests must never see prices:

1. A WP mu-plugin (`wp/mu-plugins/nexum-headless.php`) strips `prices` from unauthenticated Store API product responses. This is the enforcement point — UI gating is cosmetic on top of it.
2. Therefore static/ISR pages **never contain prices** (build-time fetches are unauthenticated → `prices: null`). Do not try to render prices server-side; the shared ISR cache would leak them or poison guest views.
3. Signed-in users fetch prices client-side via `/api/prices?ids=…`, a route handler that forwards the JWT from the httpOnly cookie. A 401 there means expired JWT → `expireSessionAndRedirect()` (`src/lib/session.ts`).

**Checkout is a redirect, never a form.** Payments stay on the WooCommerce checkout page (high-risk payment gateways work only there). Never build payment/checkout UI in Next.js; the cart page's only exit is `buildCheckoutUrl(cartKey)`.

**Auth state lives in two cookies.** `nexum_token` (httpOnly, JWT — only route handlers read it) and `nexum_user` (readable display name — client components read it via `AuthProvider`). Client code must never handle the JWT.

**Compliance is structural.** The research-use-only disclaimer renders from the `COMPLIANCE_DISCLAIMER` constant inside the root layout's `<Footer />`, so no page can omit it. Don't move it into individual pages.

**WP-side code lives in the repo.** `wp/mu-plugins/nexum-headless.php` is version-controlled here and manually uploaded to `wp-content/mu-plugins/`. If frontend changes assume new WP behavior (CORS origins, endpoints), update this file in the same commit.

## TypeScript conventions

- `strict` is on. No `any`, no non-null assertions to silence errors — fix the type. `unknown` + narrowing for external data.
- API shapes live in `src/lib/types.ts` only — `Product`, `ProductPrices`, `Cart`, `CartItem` mirror Store API / CoCart v2 responses (only fields we consume). Extend these; never redeclare response shapes inline.
- `prices: ProductPrices | null` — `null` means *gated or unavailable*, and every consumer must handle it. This nullability is intentional; do not "fix" it.
- Money is **strings in minor units** (`"4999"` = $49.99) end-to-end, exactly as the APIs return it. Convert to display strings only via `formatAmount`/`formatPrice` in `src/lib/pricing.ts`. Never do float math on prices, never format inline.
- Route handlers take `NextRequest` (not `Request`) — this keeps them directly testable in Vitest (`new NextRequest(url, init)`).
- Component props: explicit `interface XxxProps` above the component. Callbacks typed precisely (`(itemKey: string, quantity: number) => Promise<void>`, not `Function`).

## Component conventions

- **Server components by default.** `"use client"` only where state/effects/browser APIs are needed. Current client components: providers, Header, ProductGrid, AddToCart, PurchasePanel, cart/login/register/contact pages. Keep new ones server-side unless they genuinely need interactivity.
- **Pure display components take props, not context.** `ProductCard` receives `{ product, authed, prices }` — it never fetches or reads providers. Data fetching happens in the nearest client boundary (`ProductGrid`, `PurchasePanel`). Follow this split for new UI: fetch high, render pure.
- **Context comes from exactly two providers** (`AuthProvider`, `CartProvider`), both wired once in the root layout. Access only via their `useAuth`/`useCart` hooks (which throw outside the provider). Don't add new global contexts when prop-drilling one level suffices.
- **All WP communication goes through `src/lib/wp/`** (`store-api.ts`, `cocart.ts`). Components never call `fetch` against the WP origin directly; server-only calls that need the JWT go through `/api/*` route handlers.
- Reuse before creating: `ProductGrid` has `showFilters` for its variants (catalog vs. home sections); `FaqAccordion` takes `entries`. Prefer adding a prop to an existing component over forking it.

## Testing conventions

- TDD per the plan: failing test → minimal implementation → pass → commit. Tests live next to source (`src/**/*.test.{ts,tsx}` — the Vitest include pattern); Playwright specs live in `e2e/` (excluded from Vitest).
- Mock at the module boundary: components mock `@/lib/wp/cocart` with `vi.mock`; lib clients stub global `fetch` with `vi.stubGlobal`. Don't mock React contexts directly — render inside the real providers (cookie-driven) unless the component test specifically stubs the hooks (see `add-to-cart.test.tsx`).
- Cookie-dependent tests must clear cookies in `beforeEach`/`afterEach` (jsdom persists them across tests in a file).
- The WP-side gate has its own regression check (curl, plan Task 2 Step 3): unauthenticated Store API responses must contain `"prices":null`. Re-run it after any mu-plugin change.

## Design tokens

"Specimen label" lab aesthetic, defined once in `src/app/globals.css` `@theme`: `--color-base`, `--color-surface`, `--color-line`, `--color-accent` (electric teal) → use as Tailwind classes (`bg-base`, `bg-surface`, `border-line`, `text-accent`). Fonts: Archivo (`font-sans`) + IBM Plex Mono (`font-mono` — reserved for the wordmark, prices, purity figures, and REF/batch metadata). Atmosphere (graph-paper grid, grain overlay) and the `.reveal` stagger animation live in `globals.css` — reuse them, don't re-implement per page. Accent is for data highlights, not decoration. Don't introduce raw hex values in components.
