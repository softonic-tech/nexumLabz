# Nexum Labs

Nx monorepo for a bilingual (Spanish default / English) sports-supplements
e-commerce platform.

A NestJS API + PostgreSQL + TagadaPay is being built as the new source of truth.
The migration is **additive**: `apps/storefront` keeps rendering off
WordPress/WooCommerce (`https://nexumlabs.eu`) until it is cut over in a later pass.

- Conventions and architecture rules: `CLAUDE.md`
- `docs/superpowers/**` is **historical only by default** — it describes the superseded
  Woo-backed design. The one exception is
  `docs/superpowers/specs/2026-07-21-tagadapay-integration-contract.md`, the TagadaPay
  design lock, which is **binding**. See the note at the top of `CLAUDE.md`.

## Workspace

| Project | Status | Purpose |
|---|---|---|
| `apps/storefront` | **live** | Next 15 public storefront, Woo-backed |
| `apps/dashboard` | shell | Customer + admin dashboard |
| `apps/api` | shell | NestJS 11 HTTP API |
| `apps/worker` | shell | pg-boss consumers + cron |
| `libs/*` | shells | contracts, db, money, config, i18n, ui, email-templates, testing, observability |

## Storefront architecture (current)

- **Products** — WooCommerce Store API, ISR (60s revalidate + on-demand webhook). Prices are **public**, rendered server-side.
- **i18n** — next-intl. Spanish at `/` (no prefix), English at `/en`. UI strings live in `apps/storefront/messages/{es,en}.json`. Components import `Link`/`useRouter`/`usePathname` from `@/i18n/navigation`.
- **Cart** — CoCart session; cart key in the `nexum_cart_key` cookie.
- **Checkout** — today, a redirect to `{WP}/checkout/?cocart-load-cart={key}`. This is **scheduled to be replaced** by TagadaPay hosted checkout against the new API — see the payments section of `CLAUDE.md`.
- **Accounts** — currently the WP `my-account` page (the header links out). `apps/dashboard` replaces this.

## Local development

**pnpm only — never `npm install`.**

```bash
pnpm install
cp .env.example apps/storefront/.env.local   # then set NEXT_PUBLIC_WP_URL etc.
pnpm dev                                     # http://localhost:3000
```

Next resolves env files from the **app root**, so storefront values belong in
`apps/storefront/.env.local`, not at the workspace root.

## Scripts

All scripts delegate to Nx and run across every project.

| Command | Purpose |
|---|---|
| `pnpm dev` | Storefront dev server (`pnpm dev:dashboard` for the dashboard) |
| `pnpm test` | Unit/integration tests (Vitest) |
| `pnpm typecheck` | TypeScript check |
| `pnpm lint` | ESLint (incl. the `next/link` guard and Nx module boundaries) |
| `pnpm e2e` | Playwright E2E (starts the dev server; needs network to the WP backend) |
| `pnpm build` | Production builds (storefront performs ISR fetches — needs `NEXT_PUBLIC_WP_URL`) |
| `pnpm affected` | typecheck + lint + test + build, scoped to affected projects |
| `pnpm tagada:register-webhook` | **One-off, per environment.** Registers the TagadaPay CRM webhook endpoint and prints `TAGADA_WEBHOOK_SECRET` |

Single project: `pnpm nx run storefront:test`. Bypass the cache with `--skip-nx-cache`.

### Standing up TagadaPay in a new environment

The API will not boot without `TAGADA_WEBHOOK_SECRET`, and that value exists nowhere
until the webhook endpoint is registered. Order of operations:

```bash
export TAGADA_API_KEY=sk_crm_test_…      # CRM plane key
export TAGADA_STORE_ID=store_…
pnpm tagada:register-webhook -- --url https://<host>/v1/webhooks/tagada
```

The secret is printed to stdout once — never to the logger, which redacts it by path —
and goes straight into that environment's secret store. Re-running for a URL that is
already registered reprints the existing secret rather than creating a second endpoint;
two endpoints on one URL deliver every event twice under two different secrets, and only
one of them verifies. **Each environment needs its own secret**: sharing staging's with
production means a delivery captured at staging replays against production, because the
CRM HMAC covers the raw body alone with no timestamp bound into it.

## Environment variables

`.env.example` at the workspace root enumerates every key across all apps with
placeholder values. The storefront needs:

```
NEXT_PUBLIC_WP_URL=https://nexumlabs.eu          # WP/Woo base URL (no trailing slash)
WP_IMAGE_HOST=nexumlabs.eu                        # hostname for next/image
REVALIDATE_SECRET=...                             # shared secret for the revalidate webhook
NEXT_PUBLIC_AFFILIATE_SIGNUP_URL=https://nexumlabs.eu/affiliate-registration/
NEXT_PUBLIC_API_URL=http://localhost:3333          # platform API (no trailing slash)
```

`NEXT_PUBLIC_API_URL` is read in the browser by the post-checkout processing screen
(`/checkout/processing?order=…`, the TagadaPay return URL), which polls
`GET /v1/payments/orders/:number/status` until the payment settles. An order becomes
`PAID` only via a verified webhook, so that page asks the API instead of trusting the
redirect it arrived on.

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

- **Sanitize WP HTML** — the PDP renders `product.short_description`/`description` via `dangerouslySetInnerHTML`. WooCommerce sanitizes on write (`wp_kses_post`), so the risk requires a compromised WP admin or a plugin writing raw to the DB. For defense-in-depth, sanitize at read time in `apps/storefront/src/lib/wp/store-api.ts` (e.g. `isomorphic-dompurify`, runs once per ISR window).
- **Rate-limit the contact endpoint** — `/api/contact` → `nexum/v1/contact` is unauthenticated. Add IP rate limiting (Vercel edge middleware or a limiter) and/or a honeypot field to prevent inbox flooding.

## Testing notes

- Unit/integration: Vitest + Testing Library (`apps/storefront/src/**/*.test.{ts,tsx}`).
- E2E: Playwright (`apps/storefront-e2e/`). The cart→checkout test skips automatically until CoCart is installed on the WP backend.
- One error-path behavior (AddToCart showing an alert when `add()` rejects) is covered in E2E rather than a unit test — see the note in `apps/storefront/src/components/add-to-cart.test.tsx`.
