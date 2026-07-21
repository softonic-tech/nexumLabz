# Nexum Labs — Headless WooCommerce Storefront Design

**Date:** 2026-06-11
**Status:** **SUPERSEDED — historical only. Do not implement from this document.**
Originally approved by user (sections reviewed individually); revised v2 same day.

## Superseded by (2026-07-21)

The commerce architecture described below — WooCommerce as the source of truth for
products, cart, orders and payments, with checkout as a redirect to the native WooCommerce
checkout page — has been replaced by a NestJS API + PostgreSQL + TagadaPay. The
replacements are:

- `docs/superpowers/specs/2026-07-21-tagadapay-payment-gateway-design.md` — the approved
  payment-gateway design.
- `docs/superpowers/specs/2026-07-21-tagadapay-integration-contract.md` — its design lock,
  which is **binding**; where it disagrees with this file, it wins without argument.

**What survives here, and it is the only reason this file is kept:** the storefront's
*presentation* decisions still hold, because `apps/storefront` was moved into the Nx
monorepo untouched and still renders off WordPress until a later pass cuts it over. The
specimen-label design direction, the bilingual next-intl routing (Spanish at `/`, English
at `/en`), the structural EU food-supplement disclaimer in the root-layout footer, and the
ISR + webhook revalidation model are all live today.

**What is dead:** every payment, checkout, cart-ownership and order statement in this
document. Two specific traps for anyone reading further:

1. **"Checkout happens on the native WooCommerce checkout page via redirect"** is obsolete.
   Checkout redirects to TagadaPay hosted checkout, and an order becomes `PAID` only via a
   signature-verified webhook whose reported amount matches our own ledger.
2. **The "Constraints & Context" note that Stripe/PayPal/Square prohibit research
   peptides** was written when the niche was research peptides. Revision v2 below already
   repositioned the store as sports supplements, and the current gateway is TagadaPay — a
   PSP orchestrator that may route card traffic over Stripe rails internally. Do not read
   that line as a live constraint on payment-provider choice.

## Revision v2 — 2026-06-11 (supplement pivot)

Verified against the live backend (https://nexumlabs.eu): the store sells **sports supplements** (Spanish content), not research peptides. User decisions:

1. **Niche:** precision sports supplements. All peptide compliance copy replaced by the standard EU food-supplement disclaimer.
2. **Language:** bilingual via next-intl — Spanish default (`/`), English (`/en`).
3. **Pricing:** public — gated pricing dropped. Prices render directly from the Store API in ISR pages; the mu-plugin price gate, `/api/prices`, and all Next-side auth UI (login/register pages, AuthProvider, JWT cookie routes) are removed. Accounts/order history live on the WP `my-account` page (header links to it).
4. **Unchanged:** headless architecture (Store API + CoCart + redirect checkout), specimen-label design direction, bundles, affiliate program, ISR + webhook revalidation.

Where this revision conflicts with sections below, this revision wins. Implementation deltas: plan **Addendum A**.

## Summary

Nexum Labs is an e-commerce site for research-grade peptides (laboratory use only), modeled on the structure and conversion patterns of ascendbiolabs.com but with a distinct brand identity. The frontend is a Next.js 15 (App Router) application. The backend is the user's existing WordPress + WooCommerce install, used headlessly for products, cart, orders, and payments. Checkout happens on the native WooCommerce checkout page via redirect, so high-risk payment gateways work without custom integration.

## Constraints & Context

- **Existing backend:** WordPress + WooCommerce already running, products already loaded with images and prices.
- **High-risk niche:** Research peptides are prohibited by Stripe/PayPal/Square. Payment processing uses a high-risk gateway plugin on the WooCommerce side (merchant account is a business decision outside this project's scope). The redirect-checkout architecture exists specifically so gateway plugins work unmodified.
- **Branding:** No existing assets. This project creates the Nexum Labs identity (wordmark, palette, typography).
- **Compliance:** "For laboratory research use only — not for human consumption" disclaimer must appear site-wide (rendered from a constant in the root layout footer so it cannot be omitted per-page).

## Architecture

```
┌─────────────────────────┐         ┌──────────────────────────────┐
│  Next.js 15 (App Router)│  HTTPS  │  WordPress + WooCommerce     │
│  nexumlabs.com          │ ──────► │  shop.nexumlabs.com (or /wp) │
│                         │         │                              │
│  - Home, catalog, PDP   │         │  Plugins:                    │
│  - Cart UI (CoCart API) │         │  - CoCart (headless cart)    │
│  - Login/account        │         │  - JWT Auth                  │
│  - Bundles, affiliate,  │         │  - Bundles plugin            │
│    FAQ, contact pages   │         │  - AffiliateWP or SliceWP    │
│                         │         │  - High-risk payment gateway │
│  ISR product pages      │         │                              │
└─────────────────────────┘         │  Native checkout page        │
         │                          │  (styled to match brand)     │
         └── redirect at checkout ──►──────────────────────────────┘
```

**Chosen approach: WooCommerce Store API + CoCart** (over WPGraphQL/WooGraphQL and REST v3 custom). Rationale:

- Store API (`/wc/store/v1/products`) is built-in, public, and needs no API keys.
- CoCart provides headless cart sessions and — critically — a "load cart from session" URL that hands the cart to the native WooCommerce checkout on redirect. This solves the hardest integration problem out of the box.
- WooGraphQL has spotty maintenance; REST v3 has no cart endpoints (cart and handoff would be built from scratch).

WP admin remains the management surface for products, orders, and coupons. No custom admin is built.

## Pages & Components

### Routes (Next.js App Router)

| Route | Content | Rendering |
|---|---|---|
| `/` | Hero (purity/shipping claims), new arrivals carousel, best sellers grid, comparison section, bundles teaser, FAQ accordion, CTA footer | ISR |
| `/products` | Catalog grid + category filter (GLP-1, repair, secretagogues, etc.) | ISR |
| `/products/[slug]` | PDP: gallery, COA/purity info, price (gated), add-to-cart, related products | ISR |
| `/bundles` | Bundle cards linking to bundle PDPs | ISR |
| `/cart` | Cart page (CoCart), checkout button → redirect | Client |
| `/login`, `/register` | JWT auth forms | Client |
| `/affiliate` | Program info + signup form → AffiliateWP/SliceWP | Static |
| `/contact` | Contact form (→ WP or email API) | Static |
| `/faq` | Accordion | Static |
| `/terms`, `/privacy`, `/shipping-returns` | Legal + research-use-only disclaimer | Static |

### Shared components

Header (nav, cart count, account), Footer (compliance disclaimer block), ProductCard (gated price logic), AddToCart, AuthGate.

### Design language

Distinct identity, same clinical vibe as the reference:

"Specimen label" — precision laboratory aesthetic:

- Dark clinical: near-black base, electric teal accent used surgically (data highlights, not decoration), white type.
- Typography: Archivo (display + body) with IBM Plex Mono for all data — prices, purity figures ("99.8%"), REF/batch numbers.
- Atmosphere: faint graph-paper grid background + film-grain overlay (lab-notebook feel).
- Product cards styled as specimen/COA labels: mono-typeset metadata strip (category, REF number), dashed rule, gated price line; accent border-sweep on hover.
- Motion: staggered load reveals (CSS-only, respects prefers-reduced-motion).
- "NEXUM LABS" wordmark — geometric, lab-grade feel.

## Data Flow & Auth

### Product data

- Next.js server fetches `/wp-json/wc/store/v1/products` at build/revalidate time → ISR cache (revalidate ~60s).
- Optional later enhancement: WooCommerce webhook → Next.js on-demand revalidation route for instant product updates.

### Auth & gated pricing

1. User registers/logs in via Next.js form → POST to WP JWT endpoint.
2. JWT stored in an httpOnly cookie set by a Next.js route handler (never localStorage).
3. Authenticated price fetches go through a Next.js server route that forwards the JWT to WP.
4. **Server-side gate:** a small WP mu-plugin strips `prices` from Store API responses for unauthenticated requests. The UI shows "Sign in to view pricing" for guests. The gate is enforced on the backend, not just hidden in the UI.
5. JWT login also establishes the WP session cookie via CoCart's login endpoint, so the user is already logged in when redirected to checkout (pre-filled name/email, seamless handoff).

### Cart flow

1. Add to cart → CoCart `POST /cocart/v2/cart/add-item` with a cart key.
2. Cart key persisted in a cookie; cart state lives server-side in WooCommerce sessions (survives browser sessions).
3. Checkout click → redirect to `shop.nexumlabs.com/checkout/?cocart-load-cart={cart_key}` → native checkout with items loaded. Payment plugins operate untouched.

### Bundles

**Default: WPC Product Bundles (free tier).** Fallback to WooCommerce native grouped products only if WPC conflicts with the existing install. Bundles surface through the Store API as products with bundle metadata; Next.js renders the contents list. Add-to-cart adds the bundle parent product.

### Affiliate program

**Default: SliceWP (free tier).** Upgrade path to AffiliateWP (paid) if more robust tracking/payouts are needed later. The Next.js `/affiliate` page posts signups to the plugin's registration endpoint. Tracking uses `?ref=` params — this works because checkout lands on the WP domain, where the plugin's tracking cookie is set. Affiliate dashboards stay on the WP side in v1.

## Error Handling

- **WP unreachable at request time:** ISR serves stale cache; product pages never hard-fail.
- **Cart API errors:** toast + retry. Invalid/expired cart key → create fresh cart; if silent re-add fails, inform the user.
- **Auth 401 from WP:** clear cookie, redirect to `/login` with return URL.
- **Stock changes between browse and checkout:** native Woo checkout validates stock — a built-in benefit of the redirect approach.
- **Compliance block:** rendered from a constant in the root layout footer — cannot be accidentally omitted on any page.

## Testing

- **Unit (Vitest):** price-gating display logic, cart state hooks.
- **Integration:** mocked Store API/CoCart responses — catalog render, gated vs. ungated price display, cart add/remove.
- **E2E (Playwright), happy path against staging WP:** browse → login → add to cart → redirect lands on Woo checkout with correct items.
- **WP-side gate regression test:** an unauthenticated Store API call must NOT contain prices.

## Deployment

- Next.js → Vercel (or any Node host).
- WP side (existing install) needs: HTTPS, CORS headers allowing the Next.js origin, and the plugins listed in the architecture diagram installed.
- Env vars: `WP_BASE_URL`, on-demand revalidation secret. No WooCommerce consumer keys required (Store API is public; CoCart is session-based).
- WP checkout/my-account pages receive a minimal brand theme (logo, colors) so the redirect feels seamless.

## Out of Scope (v1)

- Fully headless checkout (payment forms in Next.js)
- Affiliate dashboard inside Next.js
- Product reviews
- Multi-currency
- Custom transactional email templates (WooCommerce defaults handle email)
