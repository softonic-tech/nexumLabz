# CLAUDE.md

Guidance for Claude Code (claude.ai/code) working in this repository.

## Project

Nexum Labs — an Nx monorepo for a precision sports supplements e-commerce platform.
Bilingual throughout (Spanish default at `/`, English at `/en`, via next-intl).

**The architecture is mid-migration and the direction is settled — do not relitigate it.**
A new NestJS API + PostgreSQL + TagadaPay is becoming the source of truth for products,
customers, carts, orders, payments and email. WooCommerce is legacy. The migration is
**additive**: the existing storefront keeps rendering off WordPress until it is cut over
in a later pass.

`docs/superpowers/**` is **historical context by default, never requirements** — it
describes the superseded Woo-backed design.

**One file in that tree is the exception and is BINDING:**
`docs/superpowers/specs/2026-07-21-tagadapay-integration-contract.md`. It is the
TagadaPay design lock — every payments decision, every recorded deviation, and the
evidence each rests on. Where it disagrees with the code, it wins and the code is the
defect; where the code has to deviate, the contract is amended in the same commit.
Treating it as historical because of the directory it sits in is how the payments plane
gets rebuilt from a superseded Woo design.

## Workspace layout

```
apps/
  storefront/       Next 15 public storefront. Woo-backed TODAY. Bilingual.
  storefront-e2e/   Playwright specs for the storefront.
  dashboard/        Next 15 customer + admin dashboard. SHELL — not implemented.
  dashboard-e2e/    Playwright specs for the dashboard.
  api/              NestJS 11 HTTP API (Express adapter). SHELL.
  api-e2e/          Integration suites: supertest + real Postgres via testcontainers.
  worker/           Headless Nest process: pg-boss consumers + cron. SHELL.
libs/
  contracts/        ts-rest routers + zod schemas. Depends on NOTHING but zod.
  db/               Prisma client, schema, migrations, ownership-scoped repos. SERVER ONLY.
  money/            The ONLY money implementation.
  config/           Zod-validated, fail-fast typed env config.
  i18n/             Shared locale routing + locale-aware navigation.
  ui/               Shared React components.
  email-templates/  React Email templates, rendered in both es and en.
  testing/          Test fakes and builders.
  observability/    Logging, tracing, request-id propagation.
wp/                 mu-plugin, version-controlled here, uploaded to WP by hand.
docs/               Historical specs and plans (superseded).
```

The `libs/*` shells and the `api` / `worker` / `dashboard` app shells typecheck and build
but implement nothing yet. Later passes own their contents.

## Commands

**pnpm only. Never `npm install`** — there is one pnpm lockfile, and a second dependency
graph is a real hazard.

```bash
pnpm install
pnpm dev                  # storefront on :3000
pnpm dev:dashboard        # dashboard on :3001
pnpm build                # nx run-many -t build
pnpm typecheck            # nx run-many -t typecheck
pnpm test                 # nx run-many -t test
pnpm lint                 # nx run-many -t lint
pnpm e2e                  # nx run-many -t e2e
pnpm affected             # typecheck,lint,test,build on affected projects only

pnpm nx run storefront:test                    # one project
pnpm nx run storefront:build --skip-nx-cache   # bypass the Nx cache
```

Env: copy `.env.example`. The storefront reads its own `apps/storefront/.env.local` —
Next resolves env from the app root, not the workspace root.

## Non-negotiable engineering rules

1. **Zero `any`.** No `as any`, no `@ts-ignore`, no `@ts-expect-error` to silence a real
   error, no non-null assertion (`!`) used to dodge a type error. Use `unknown` +
   narrowing for external data. Wrap loose library types in a typed adapter.
   ESLint enforces this repo-wide.
2. **Validate every external input at the boundary** with zod (`.strict()` on request
   schemas = whitelist + forbidNonWhitelisted). The static type must be earned at runtime,
   not asserted.
3. **Money is INTEGER minor units end-to-end.** Never floats, never `Decimal`. Format only
   through `libs/money`.
4. **No secrets in code.** All config flows through `libs/config`, which fails fast on boot.
5. **Every module ships tests.** TDD: failing test → minimal implementation → pass → commit.
6. **Never fabricate passing results.** Run the command; report the real output.

## Architecture facts that span files

**Module boundaries are mechanically enforced** by `@nx/enforce-module-boundaries` at
`error`. Tags live in each `project.json`:

- `scope:web` (storefront, dashboard) → may depend on `scope:shared` only.
- `scope:server` (api, worker) → may depend on `scope:shared` + `scope:server`.
- `libs/db` is `scope:server`, so a Next app importing it is a **lint error** — this is the
  only thing keeping Prisma out of a browser bundle.
- `libs/contracts` is `type:contract` and may depend on nothing.

**`@/*` is app-local**, mapped in each Next app's own tsconfig to that app's `./src`. It is
deliberately NOT in `tsconfig.base.json`: one shared `@/*` could only point at one app, so
a dashboard import would silently resolve into storefront source. `paths` is a **shallow
override** — declaring it in an app config replaces the base block entirely, so
cross-project `@nexum/*` aliases must be repeated there. Cross-project imports always use
`@nexum/*`.

**tsconfig.base.json has no `include`.** Every project supplies its own, so a NestJS file
can never be swallowed into the Next.js program. `apps/api/tsconfig.app.json` pins
`useDefineForClassFields: false` — `target: ES2022` flips it true by default and silently
destroys decorator metadata, producing opaque runtime DI failures rather than compile errors.

**Everything user-facing is translated.** UI strings live in
`apps/storefront/messages/{es,en}.json` — never hardcode user-visible text. Import
`Link` / `useRouter` / `usePathname` from `@/i18n/navigation`, never from `next/link` or
`next/navigation`. ESLint enforces this; the navigation module itself is the one exemption.

**`src/` and `messages/` must never be separated.** `src/i18n/request.ts` loads
translations through a template-literal dynamic import that is invisible to both tsc and
eslint. Split them and typecheck and lint stay green while every page 500s at runtime.
`apps/storefront-e2e/src/locale-smoke.spec.ts` is the only guard against this — do not
delete it.

**Compliance is structural.** The EU food-supplement disclaimer renders in the storefront's
root layout `<Footer />` (`data-testid="compliance-disclaimer"`), so no page can omit it.
Don't move it into individual pages.

**WP-side code lives in the repo.** `wp/mu-plugins/nexum-headless.php` is uploaded to
`wp-content/mu-plugins/` manually. Frontend changes assuming new WP behaviour (CORS
origins, endpoints) must update it in the same commit.

## Payments — this SUPERSEDES the old rules

The former standing rules *"checkout is a redirect, never a form"* and *"never build
payment/checkout UI in Next.js"* are **deliberately obsolete**. Checkout redirects to
**TagadaPay hosted checkout**. There is no Stripe code in this repository; Tagada is a
PSP orchestrator and may route card traffic over Stripe rails internally.

- **Our API is the source of truth; Tagada is a downstream replica.** Sync is one-way,
  through a transactional outbox — never an inline Tagada call in a request handler.
- **The catalog mirror is load-bearing, not an optimisation.** Tagada checkout items are
  `{ variantId, quantity }` and an amount cannot be passed in, so a variant that has not
  synced cannot be purchased. Sync failure is an outage.
- **An order becomes PAID only via a signature-verified webhook whose reported amount
  matches our own.** The browser return URL renders a "processing" state and polls. A
  client-side success redirect is forged in ten seconds.
- **The webhook's reported amount is untrusted input.** A mismatch — or an absent amount —
  moves the order to `PAYMENT_MISMATCH` and alerts. It never becomes `PAID`. Our ledger
  stays authoritative and a silent mispricing becomes a loud failure.
- **Webhook verification is ours, not the SDK's.** `tagada.webhooks.constructEvent` is an
  unvalidated `JSON.parse` into a caller-named generic, and the SDK's honest verifier is
  not exported. See `payments/webhook/tagada-signature.ts`.
- The grand total is **always** recomputed server-side. The API never accepts an amount
  from the client.
- Full contract: `docs/superpowers/specs/2026-07-21-tagadapay-integration-contract.md` —
  **binding, not historical**, notwithstanding the `docs/superpowers/**` default above.
  It is the only file in that tree with that status; see the note at the top of this file.

## TypeScript conventions

- `strict` everywhere, plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noImplicitOverride`, `noFallthroughCasesInSwitch`, `noImplicitReturns`.
  **Known exception:** `apps/storefront` scopes off the first two, recorded as tech debt in
  its `tsconfig.json`, because the migration required moving it untouched. New code does
  not get that exemption.
- Storefront Woo API shapes live in `apps/storefront/src/lib/types.ts` only. Note
  `prices: ProductPrices` is **NON-nullable** — price gating was removed (mu-plugin v2.0.0)
  and prices are unconditionally public. Any older doc claiming that nullability is
  intentional is wrong.
- Route handlers take `NextRequest` (not `Request`) so they stay directly testable in Vitest.
- Component props: explicit `interface XxxProps` above the component. Callbacks typed
  precisely (`(itemKey: string, quantity: number) => Promise<void>`, not `Function`).

## Component conventions

- **Server components by default.** `"use client"` only where state/effects/browser APIs
  are needed. Current client components: `CartProvider`, Header, ProductGrid, AddToCart,
  cart and contact pages.
- **Pure display components take props, not context.** `ProductCard` receives
  `{ product }`; it never fetches or reads providers. Fetch high, render pure.
- **All WP communication goes through `apps/storefront/src/lib/wp/`.** Components never
  fetch the WP origin directly; server-side mutations go through `/api/*` route handlers.
- **Context comes from one provider** (`CartProvider`), wired once in
  `[locale]/layout.tsx`. Access via `useCart` (throws outside the provider).
- Reuse before creating: `ProductGrid` has `showFilters` (catalog vs. home variants);
  `FaqAccordion` takes `entries`. Prefer a prop on an existing component over a fork.

## Testing conventions

Vitest workspace-wide (no Jest). Nest DI under Vitest is **proven working** by
`apps/api/src/nest-di.test.ts` — `unplugin-swc` supplies the decorator metadata that
esbuild drops. Keep that test; it is an architecture gate, not a feature test.

- Unit tests sit beside source: `apps/*/src/**/*.test.{ts,tsx}`, `libs/*/src/**/*.test.ts`.
- Integration suites are `apps/api-e2e/src/**/*.spec.ts`.
- Environments: `jsdom` for the Next apps, `node` for api/worker. There is **no**
  workspace-global setup file — `apps/storefront/vitest.setup.ts` must never be inherited
  by the API, which has no business knowing a WordPress URL.
- `server.deps.inline: ['next-intl']` is preserved verbatim in both Next apps' vitest
  configs. Dropping it reintroduces a "Cannot find module" resolution failure.
- The storefront `test` target deliberately omits `--passWithNoTests` (the shells have it):
  a glob that silently matches zero files must fail rather than look green.
- Mock at the module boundary: components mock `@/lib/wp/cocart` with `vi.mock`; lib clients
  stub global `fetch` with `vi.stubGlobal`. Cookie-dependent tests must clear cookies in
  `beforeEach`/`afterEach` (jsdom persists them across tests in a file).

## Design tokens

"Specimen label" lab aesthetic, defined once in `apps/storefront/src/app/globals.css`
`@theme`. **Light / royal-blue theme:**

- `--color-base: #ffffff`, `--color-surface: #f3f4f8`, `--color-line: rgba(13,15,21,.11)`
- `--color-accent: #2b2fd9` (indigo), `--color-accent-bright: #5256ff`,
  `--color-accent-ink: #2326c0`
- Use as Tailwind classes: `bg-base`, `bg-surface`, `border-line`, `text-accent`.

Fonts (loaded in `apps/storefront/src/app/[locale]/layout.tsx`): **Schibsted Grotesk**
(sans), **Instrument Serif** (display), **JetBrains Mono** (mono — reserved for the
wordmark, prices, purity figures and REF/batch metadata).

Atmosphere (graph-paper grid, grain overlay) and the `.reveal` stagger animation live in
`globals.css` — reuse them, don't re-implement per page. Accent is for data highlights, not
decoration. Never introduce raw hex values in components.

Tailwind v4 roots content detection at the app package, so each Next app's `globals.css`
declares an explicit `@source` for `libs/ui`. Without it, lib utility classes are silently
never generated — no error, just unstyled UI.
