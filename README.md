# Nexum Labs Storefront

Bilingual (Spanish default / English) headless storefront for sports supplements.
Next.js 15 frontend + WordPress/WooCommerce backend (`https://nexumlabs.eu`).

- Spec: `docs/superpowers/specs/2026-06-11-nexumlabs-design.md` (read the **Revision v2** section first)
- Plan: `docs/superpowers/plans/2026-06-11-nexumlabs-storefront.md` (**Addendum A** = supplement pivot)
- Conventions: `CLAUDE.md`

## Architecture

- **Products** — WooCommerce Store API, ISR (60s revalidate + on-demand webhook). Prices are **public**, rendered server-side.
- **i18n** — next-intl. Spanish at `/` (no prefix), English at `/en`. UI strings live in `messages/{es,en}.json`. Components import `Link`/`useRouter`/`usePathname` from `src/i18n/navigation`.
- **Cart** — CoCart session; cart key in the `nexum_cart_key` cookie.
- **Checkout** — redirect to `{WP}/checkout/?cocart-load-cart={key}`; payment stays on WooCommerce. No payment UI in Next.js.
- **Accounts** — handled on the WP `my-account` page (the header links out). There is no auth in the Next.js app.

## Local development

```bash
cp .env.local.example .env.local   # then set NEXT_PUBLIC_WP_URL etc.
npm install
npm run dev                        # http://localhost:3000
```

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server |
| `npm test` | Unit/integration tests (Vitest) |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint (incl. the `next/link` import guard) |
| `npm run e2e` | Playwright E2E (starts the dev server; needs network to the WP backend) |
| `npm run build` | Production build (performs ISR fetches — needs `NEXT_PUBLIC_WP_URL`) |

## Environment variables

```
NEXT_PUBLIC_WP_URL=https://nexumlabs.eu          # WP/Woo base URL (no trailing slash)
WP_IMAGE_HOST=nexumlabs.eu                        # hostname for next/image
REVALIDATE_SECRET=...                             # shared secret for the revalidate webhook
NEXT_PUBLIC_AFFILIATE_SIGNUP_URL=https://nexumlabs.eu/affiliate-registration/
```

## WordPress requirements (one-time, in wp-admin)

1. **Plugins** — install + activate:
   - **CoCart** (free) — headless cart API (required for cart + checkout handoff)
   - **WPC Product Bundles** (free) — bundle products (assign them to a `bundles` product category)
   - **SliceWP** (free) — affiliate program; note the registration page URL it creates and set `NEXT_PUBLIC_AFFILIATE_SIGNUP_URL`
2. **mu-plugin** — upload `wp/mu-plugins/nexum-headless.php` to `wp-content/mu-plugins/` (create the folder if absent; no activation needed). Provides the contact endpoint + CORS. Add the production domain to `NEXUM_ALLOWED_ORIGINS` before launch.
3. **Permalinks** — Settings → Permalinks → Post name (REST routes require non-Plain permalinks).
4. **Bundles category** — create a product category with slug `bundles`; assign bundle products to it.
5. **Webhooks** — WooCommerce → Settings → Advanced → Webhooks → add two (topics *Product created* and *Product updated*), delivery URL `https://<frontend-domain>/api/revalidate?secret=<REVALIDATE_SECRET>`, status Active.
6. **Payment gateway** — configure a WooCommerce payment gateway on the WP side (checkout happens there).

Verify the backend endpoints:

```bash
curl -s "$WP/wp-json/wc/store/v1/products?per_page=1" | head -c 200   # products + prices
curl -s "$WP/wp-json/cocart/v2/cart" | head -c 100                     # CoCart cart (not 404)
curl -s -X POST "$WP/wp-json/nexum/v1/contact" -H "Content-Type: application/json" \
  -d '{"name":"T","email":"t@example.com","message":"hi"}'             # {"sent":true}
```

## Deploy (Vercel)

1. Import the repo; set the env vars above.
2. Deploy, then add the production domain to the mu-plugin `NEXUM_ALLOWED_ORIGINS` and to the Woo webhook delivery URLs.
3. Style the WP checkout / my-account pages with the brand (logo + colors) so the redirect feels seamless.

## Hardening follow-ups (before high-traffic launch)

- **Sanitize WP HTML** — the PDP renders `product.short_description`/`description` via `dangerouslySetInnerHTML`. WooCommerce sanitizes on write (`wp_kses_post`), so the risk requires a compromised WP admin or a plugin writing raw to the DB. For defense-in-depth, sanitize at read time in `src/lib/wp/store-api.ts` (e.g. `isomorphic-dompurify`, runs once per ISR window).
- **Rate-limit the contact endpoint** — `/api/contact` → `nexum/v1/contact` is unauthenticated. Add IP rate limiting (Vercel edge middleware or a limiter) and/or a honeypot field to prevent inbox flooding.

## Testing notes

- Unit/integration: Vitest + Testing Library (`src/**/*.test.{ts,tsx}`).
- E2E: Playwright (`e2e/`). The cart→checkout test skips automatically until CoCart is installed on the WP backend.
- One error-path behavior (AddToCart showing an alert when `add()` rejects) is covered in E2E rather than a unit test — see the note in `src/components/add-to-cart.test.tsx`.
