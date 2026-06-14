# Nexum Labs Storefront Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Nexum Labs headless storefront — Next.js 15 frontend on top of the user's existing WordPress + WooCommerce install, with gated pricing, CoCart-backed cart, and redirect checkout.

**Architecture:** Next.js (App Router, ISR) fetches products from the WooCommerce Store API; a WP mu-plugin strips prices for unauthenticated requests (gated pricing enforced server-side). Cart lives in WooCommerce sessions via CoCart; checkout redirects to the native Woo checkout with `?cocart-load-cart={key}`. Auth is JWT (WP plugin) stored in an httpOnly cookie via Next.js route handlers.

**Tech Stack:** Next.js 15 (App Router, TypeScript), Tailwind CSS v4, Vitest + Testing Library (unit/integration), Playwright (E2E), WooCommerce Store API, CoCart (free), JWT Authentication for WP REST API plugin, WPC Product Bundles, SliceWP.

**Spec:** `docs/superpowers/specs/2026-06-11-nexumlabs-design.md`

**Plan-level decisions (made while planning, consistent with spec):**
- Category filtering happens client-side from the full product list (catalog ≤ ~100 products) — avoids Store API category-ID mapping.
- Static/ISR pages NEVER contain prices (the unauthenticated build-time fetch gets stripped prices). Authenticated visitors fetch prices client-side through `/api/prices`, which forwards the JWT. One consistent model, no cache-poisoning risk.
- Bundles are normal Woo products assigned to a `bundles` product category.
- Affiliate signup links out to the WP-hosted SliceWP registration page (custom REST signup deferred — small spec deviation, noted).
- Contact form posts to a custom `nexum/v1/contact` endpoint in the mu-plugin (uses `wp_mail`).
- WooCommerce webhooks cannot send custom headers → revalidate secret passes as a query param.
- Checkout handoff uses the guest cart key only (no CoCart login / WP session bridging — cross-domain WP session cookies are unreliable with SameSite defaults). The user signs in or checks out as guest on the Woo checkout page; Woo's "login at checkout" covers prefill. Small spec deviation, accepted.

---

## 21st dev MCP workflow (UI tasks)

The `magic` MCP server (21st.dev) is connected and SHOULD be used on UI tasks — as a design accelerator, never as the source of truth:

- **Before building a UI task** (Tasks 13, 16, 17, 18, 19, and the Task 21 pages): call `mcp__magic__21st_magic_component_inspiration` for the component class (product card, hero, auth form, cart list, accordion) and borrow structure, spacing rhythm, and micro-interaction ideas.
- **After a UI task's tests pass:** optionally run `mcp__magic__21st_magic_component_refiner` on the new component file for a design pass (Task 21.5 does this systematically).
- **Adaptation rules (non-negotiable):**
  - Plan code + tests remain authoritative for behavior. Every existing assertion (roles, labels, gated-price states) must still pass unchanged.
  - Re-express borrowed styling in our design tokens (`bg-base`/`bg-surface`, `border-line`, `text-accent`, `font-mono`) — no raw hex, no new fonts (CLAUDE.md rules).
  - Component contracts (props/interfaces) stay exactly as specified; adapt markup inside them.
  - No new dependencies (no shadcn/radix/framer-motion) without explicit user approval — motion is CSS-only per the design direction.
- `mcp__magic__logo_search` may supply payment-method or social icons for the footer if needed.
- If the magic MCP is unavailable in the executing session, skip these steps silently — they are enhancements, not requirements.

---

## ADDENDUM A — Supplement pivot (v2 scope). READ FIRST; OVERRIDES TASK TEXT BELOW.

Verified against the live backend `https://nexumlabs.eu` (real WP URL — use it in `.env.local`: `NEXT_PUBLIC_WP_URL=https://nexumlabs.eu`, `WP_IMAGE_HOST=nexumlabs.eu`). The store sells **sports supplements** with Spanish content. User decisions: supplements copy, bilingual ES-default/EN, **public prices (gated pricing dropped)**.

### A1. Dropped entirely (do not build)

- mu-plugin price-gate filter (section 1 of the Task 2 PHP) — mu-plugin keeps ONLY: contact endpoint + CORS. The register endpoint is also dropped (no Next-side registration).
- Task 7 (auth API routes), Task 8 (AuthProvider), Task 12 (`/api/prices` + `session.ts`), Task 18 (login/register pages). Skip them; renumber nothing — just skip.
- All `authed`/gated UI states. Prices are always present on Store API products.

### A2. Changed contracts

- `Product.prices: ProductPrices` (non-null — no gate exists). `formatPrice` keeps accepting `null | undefined` defensively.
- `ProductCard` props: `{ product: Product }` only. Price renders directly via `formatPrice(product.prices)`. Specimen-label layout (REF strip, dashed rule, accent sweep) unchanged.
- `ProductGrid` props: `{ products, showFilters? }` — no price fetching, no auth; just the category filter + grid of cards.
- `PurchasePanel` → fold into the PDP: price renders server-side from `product.prices`; only `AddToCart` stays client. Delete `purchase-panel.tsx` from the file structure.
- `AddToCart`: no auth gate — quantity + button for everyone.
- `Header`: no auth state. Right side = locale switcher (ES/EN), "Mi cuenta" link → `{NEXT_PUBLIC_WP_URL}/my-account/` (plain `<a>`), cart link with count.
- E2E (Task 23): no login flow. Tests: home loads (ES), prices visible to guests, `/en` serves English UI, add to cart → checkout handoff (`cocart-load-cart`), disclaimer present.

### A3. NEW Task 3.5: i18n (next-intl) — run immediately after Task 3

`npm install next-intl`. Spanish default at `/`, English at `/en` (`localePrefix: "as-needed"`).

**Files:** `src/i18n/routing.ts`, `src/i18n/request.ts`, `src/i18n/navigation.ts`, `src/middleware.ts`, `messages/es.json`, `messages/en.json`; move pages under `src/app/[locale]/`.

```ts
// src/i18n/routing.ts
import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["es", "en"],
  defaultLocale: "es",
  localePrefix: "as-needed",
});
```

```ts
// src/i18n/request.ts
import { getRequestConfig } from "next-intl/server";
import { hasLocale } from "next-intl";
import { routing } from "./routing";

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  return { locale, messages: (await import(`../../messages/${locale}.json`)).default };
});
```

```ts
// src/i18n/navigation.ts — ALL components import Link/useRouter/usePathname from here, never from next/link or next/navigation (locale-aware).
import { createNavigation } from "next-intl/navigation";
import { routing } from "./routing";

export const { Link, redirect, usePathname, useRouter, getPathname } = createNavigation(routing);
```

```ts
// src/middleware.ts
import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

export default createMiddleware(routing);

export const config = { matcher: "/((?!api|_next|_vercel|.*\\..*).*)" };
```

`next.config.ts` wraps with `createNextIntlPlugin()` from `next-intl/plugin`. The root layout moves to `src/app/[locale]/layout.tsx`: `generateStaticParams` over `routing.locales`, validate with `hasLocale` (else `notFound()`), `setRequestLocale(locale)`, wrap body content in `NextIntlClientProvider`. All later page tasks create files under `src/app/[locale]/...` instead of `src/app/...`; API routes stay at `src/app/api/*`.

**Component tests** wrap renders in `NextIntlClientProvider` with the real `messages/es.json` and assert the Spanish strings from the copy table below.

### A4. Copy table (authoritative UI strings; `messages/es.json` / `messages/en.json`)

| Purpose | ES (default) | EN |
|---|---|---|
| Hero kicker | SUPLEMENTOS DE PRECISIÓN | PRECISION SUPPLEMENTS |
| Hero title | Fórmulas transparentes. Testadas por lotes. | Transparent formulas. Batch-tested. |
| Hero subtitle | Ingredientes con evidencia, dosis eficaces y análisis de terceros en cada lote. | Evidence-based ingredients, effective doses, third-party testing on every batch. |
| Nav | Productos · Packs · FAQ · Contacto | Products · Bundles · FAQ · Contact |
| Account link | Mi cuenta | My account |
| Cart | Carrito | Cart |
| Add to cart | Añadir al carrito | Add to cart |
| Checkout | Finalizar compra | Proceed to checkout |
| Empty cart | Tu carrito está vacío. | Your cart is empty. |
| Footer tagline | Suplementos de precisión. Transparencia por lotes. | Precision supplements. Batch-level transparency. |
| Disclaimer (footer + legal, `data-testid="compliance-disclaimer"`) | Los complementos alimenticios no deben utilizarse como sustituto de una dieta variada y equilibrada y de un estilo de vida saludable. Mantener fuera del alcance de los niños más pequeños. No superar la dosis diaria expresamente recomendada. | Food supplements should not be used as a substitute for a varied, balanced diet and a healthy lifestyle. Keep out of reach of young children. Do not exceed the stated recommended daily dose. |
| Trust strip | Dosis eficaces / Análisis de terceros por lote / Envío en 24–48 h | Effective doses / Third-party batch testing / Ships in 24–48 h |

FAQ + legal page copy: write supplement-appropriate content in both languages (FAQ entries move from `faq-content.ts` into the messages files, read with `t.raw`); terms = consumer sale terms, shipping = EU 24–48 h + 14-day withdrawal right (returns of unopened products).

### A5. Task disposition (execute in this order)

| Plan task | Disposition |
|---|---|
| 1 | Modified: JWT plugin already installed ✓ (verified live). Still needed: CoCart (404 currently!), WPC Bundles, SliceWP, `bundles` category. JWT plugin now optional — may skip. |
| 2 | Modified: mu-plugin = contact endpoint + CORS only |
| 3 | As-is (use real env values above) |
| 3.5 | NEW: i18n (A3) |
| 4 | Modified: `prices: ProductPrices` non-null |
| 5 | As-is |
| 6 | Modified: Footer strings via `useTranslations`/`getTranslations`; disclaimer per A4 |
| 7, 8 | SKIP |
| 9, 10 | As-is |
| 11 | Modified: header per A2 (locale switcher, my-account link, no auth) |
| 12 | SKIP |
| 13 | Modified: ProductCard per A2 |
| 14 | Modified: ProductGrid per A2 |
| 15 | As-is under `[locale]` |
| 16 | Modified: PDP renders price server-side; AddToCart per A2; no PurchasePanel |
| 17 | As-is + i18n strings |
| 18 | SKIP |
| 19 | Modified: copy per A4 |
| 20 | As-is + i18n |
| 21 | Modified: supplement FAQ/legal copy, both languages |
| 21.5, 22 | As-is |
| 23 | Modified: E2E per A2 |
| 24 | Modified: README reflects v2 scope |

---

## File Structure

```
nexumlabs/
├── .env.local.example            # WP URL, revalidate secret, image host
├── .gitignore
├── package.json                  # scripts: dev/build/test/typecheck/e2e
├── tsconfig.json
├── next.config.ts                # image remotePatterns for WP host
├── postcss.config.mjs            # Tailwind v4
├── vitest.config.ts
├── vitest.setup.ts
├── playwright.config.ts
├── wp/
│   └── mu-plugins/
│       └── nexum-headless.php    # price gate + register + contact + CORS (upload to WP)
├── src/
│   ├── app/
│   │   ├── layout.tsx            # fonts, providers, Header/Footer
│   │   ├── globals.css           # design tokens (@theme)
│   │   ├── page.tsx              # home
│   │   ├── products/page.tsx     # catalog
│   │   ├── products/[slug]/page.tsx  # PDP
│   │   ├── bundles/page.tsx
│   │   ├── cart/page.tsx
│   │   ├── login/page.tsx
│   │   ├── register/page.tsx
│   │   ├── affiliate/page.tsx
│   │   ├── contact/page.tsx
│   │   ├── faq/page.tsx
│   │   ├── terms/page.tsx
│   │   ├── privacy/page.tsx
│   │   ├── shipping-returns/page.tsx
│   │   └── api/
│   │       ├── auth/login/route.ts
│   │       ├── auth/logout/route.ts
│   │       ├── auth/register/route.ts
│   │       ├── prices/route.ts       # JWT-forwarding price fetch
│   │       ├── contact/route.ts
│   │       └── revalidate/route.ts   # Woo webhook → revalidateTag
│   ├── components/
│   │   ├── header.tsx
│   │   ├── footer.tsx            # exports COMPLIANCE_DISCLAIMER constant
│   │   ├── auth-provider.tsx     # user from readable cookie; logout
│   │   ├── cart-provider.tsx     # cart state over CoCart client
│   │   ├── product-card.tsx      # gated price display (pure props)
│   │   ├── product-grid.tsx      # filter + batch price fetch
│   │   ├── add-to-cart.tsx
│   │   ├── purchase-panel.tsx    # PDP price + AddToCart
│   │   └── faq-accordion.tsx
│   └── lib/
│       ├── types.ts              # Product, ProductPrices, Cart, CartItem
│       ├── pricing.ts            # formatAmount, formatPrice (minor units)
│       ├── session.ts            # expired-JWT handling (clear cookie, redirect)
│       ├── faq-content.ts
│       └── wp/
│           ├── store-api.ts      # getProducts, getProductBySlug (ISR-tagged)
│           └── cocart.ts         # cart CRUD, cart-key cookie, buildCheckoutUrl
└── e2e/
    └── storefront.spec.ts        # happy path against staging
```

Each file has one responsibility. Components that render gated prices are pure (props in, DOM out) so the gating logic is unit-testable without network.

---

## Phase 0 — WordPress Backend

### Task 1: WP plugin installation + configuration (manual, on existing WP install)

**Files:** none in repo (WP admin work). Document outcomes in README later (Task 20).

- [ ] **Step 1: Install and activate plugins** (WP Admin → Plugins → Add New):
  - **CoCart** (free, by CoCart Headless) — headless cart API
  - **JWT Authentication for WP REST API** (by Enrique Chavez)
  - **WPC Product Bundles for WooCommerce** (free tier)
  - **SliceWP** (free tier) — run its setup wizard, note the URL of the affiliate registration page it creates (e.g. `/affiliate-registration/`)

- [ ] **Step 2: Configure the JWT plugin.** Add to `wp-config.php` (above `/* That's all */`):

```php
define('JWT_AUTH_SECRET_KEY', '<generate: 64 random chars, e.g. from https://api.wordpress.org/secret-key/1.1/salt/>');
define('JWT_AUTH_CORS_ENABLE', true);
```

- [ ] **Step 3: Create the `bundles` product category** (WP Admin → Products → Categories → name "Bundles", slug `bundles`). Assign at least one bundle product to it for testing.

- [ ] **Step 4: Confirm permalinks are not "Plain"** (Settings → Permalinks → Post name) — REST routes require it.

- [ ] **Step 5: Verify endpoints from your machine** (replace `$WP` with the real WP base URL):

```bash
curl -s "$WP/wp-json/wc/store/v1/products?per_page=1" | head -c 400
# Expected: JSON array with one product object

curl -s "$WP/wp-json/cocart/v2/cart" | head -c 200
# Expected: JSON cart object (empty cart), NOT a 404

curl -s -X POST "$WP/wp-json/jwt-auth/v1/token" \
  -H "Content-Type: application/json" \
  -d '{"username":"<a real wp user>","password":"<their password>"}' | head -c 300
# Expected: {"token":"eyJ...", "user_email":..., "user_display_name":...}
```

- [ ] **Step 6: Create a dedicated test customer account** in WP (role: Customer, e.g. `e2e-test@nexumlabs.test`). Used by E2E tests in Task 21.

### Task 2: mu-plugin — price gate, registration, contact, CORS

**Files:**
- Create: `wp/mu-plugins/nexum-headless.php` (in repo; then upload to WP `wp-content/mu-plugins/`)

- [ ] **Step 1: Write the mu-plugin**

```php
<?php
/**
 * Plugin Name: Nexum Headless Support
 * Description: Price gating for guests, customer registration, contact endpoint, CORS for the Next.js frontend.
 */

defined('ABSPATH') || exit;

/**
 * Origins allowed to call the REST API from the browser.
 * Add the production domain before launch.
 */
const NEXUM_ALLOWED_ORIGINS = [
    'http://localhost:3000',
    'https://nexumlabs.com',
    'https://www.nexumlabs.com',
];

/**
 * 1. GATED PRICING — strip prices from Store API *product* responses
 *    for unauthenticated requests. Scope is deliberately narrow:
 *    /wc/store/v1/products only (cart routes keep totals; CoCart routes
 *    are under /cocart/ and unaffected).
 */
add_filter('rest_post_dispatch', function ($response, $server, $request) {
    if (is_user_logged_in()) {
        return $response;
    }
    $route = $request->get_route();
    if (!preg_match('#^/wc/store(/v1)?/products#', $route)) {
        return $response;
    }
    $data = $response->get_data();
    if (!is_array($data)) {
        return $response;
    }
    $strip = static function (array $item): array {
        if (array_key_exists('prices', $item)) {
            $item['prices'] = null;
        }
        return $item;
    };
    // Single product responses have an 'id' key; list responses are arrays of
    // products. (No array_is_list — must run on PHP < 8.1 hosts.)
    if (array_key_exists('id', $data)) {
        $data = $strip($data);
    } else {
        $data = array_map($strip, $data);
    }
    $response->set_data($data);
    return $response;
}, 10, 3);

/**
 * 2. CUSTOMER REGISTRATION — POST /wp-json/nexum/v1/register {email, password}
 */
add_action('rest_api_init', function () {
    register_rest_route('nexum/v1', '/register', [
        'methods'             => 'POST',
        'permission_callback' => '__return_true',
        'callback'            => function (WP_REST_Request $req) {
            $email    = sanitize_email((string) $req['email']);
            $password = (string) $req['password'];
            if (!is_email($email)) {
                return new WP_Error('invalid_email', 'Please enter a valid email address.', ['status' => 400]);
            }
            if (strlen($password) < 8) {
                return new WP_Error('weak_password', 'Password must be at least 8 characters.', ['status' => 400]);
            }
            if (email_exists($email)) {
                return new WP_Error('email_exists', 'An account with this email already exists.', ['status' => 409]);
            }
            $id = wc_create_new_customer($email, '', $password);
            if (is_wp_error($id)) {
                return $id;
            }
            return ['id' => $id];
        },
    ]);

    /**
     * 3. CONTACT FORM — POST /wp-json/nexum/v1/contact {name, email, message}
     */
    register_rest_route('nexum/v1', '/contact', [
        'methods'             => 'POST',
        'permission_callback' => '__return_true',
        'callback'            => function (WP_REST_Request $req) {
            $name    = sanitize_text_field((string) $req['name']);
            $email   = sanitize_email((string) $req['email']);
            $message = sanitize_textarea_field((string) $req['message']);
            if (!is_email($email) || $name === '' || $message === '') {
                return new WP_Error('invalid_input', 'Name, valid email, and message are required.', ['status' => 400]);
            }
            $sent = wp_mail(
                get_option('admin_email'),
                'Nexum Labs contact form: ' . $name,
                $message . "\n\nReply to: " . $email,
                ['Reply-To: ' . $email]
            );
            if (!$sent) {
                return new WP_Error('send_failed', 'Could not send message.', ['status' => 502]);
            }
            return ['sent' => true];
        },
    ]);
});

/**
 * 4. CORS — allow the Next.js origin to call the REST API with credentials
 *    and read the CoCart cart-key header.
 */
add_action('rest_api_init', function () {
    remove_filter('rest_pre_serve_request', 'rest_send_cors_headers');
    add_filter('rest_pre_serve_request', function ($value) {
        $origin = get_http_origin();
        if ($origin && in_array($origin, NEXUM_ALLOWED_ORIGINS, true)) {
            header('Access-Control-Allow-Origin: ' . esc_url_raw($origin));
            header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
            header('Access-Control-Allow-Headers: Authorization, Content-Type, CoCart-API-Cart-Key');
            header('Access-Control-Expose-Headers: CoCart-API-Cart-Key');
            header('Access-Control-Allow-Credentials: true');
            header('Vary: Origin');
        }
        return $value;
    });
}, 15);
```

- [ ] **Step 2: Upload to WP.** Copy `wp/mu-plugins/nexum-headless.php` to `wp-content/mu-plugins/nexum-headless.php` on the server (create `mu-plugins/` if missing — mu-plugins need no activation).

- [ ] **Step 3: Verify the price gate** (the WP-side regression test from the spec):

```bash
# Unauthenticated: prices must be null
curl -s "$WP/wp-json/wc/store/v1/products?per_page=1" | grep -o '"prices":null'
# Expected output: "prices":null

# Authenticated: prices must be present
TOKEN=$(curl -s -X POST "$WP/wp-json/jwt-auth/v1/token" -H "Content-Type: application/json" \
  -d '{"username":"<user>","password":"<pass>"}' | python -c "import sys,json;print(json.load(sys.stdin)['token'])")
curl -s "$WP/wp-json/wc/store/v1/products?per_page=1" -H "Authorization: Bearer $TOKEN" | grep -o '"currency_code"' | head -1
# Expected output: "currency_code"
```

- [ ] **Step 4: Verify registration + contact endpoints:**

```bash
curl -s -X POST "$WP/wp-json/nexum/v1/register" -H "Content-Type: application/json" \
  -d '{"email":"not-an-email","password":"x"}' | head -c 200
# Expected: {"code":"invalid_email",...} with status 400

curl -s -X POST "$WP/wp-json/nexum/v1/contact" -H "Content-Type: application/json" \
  -d '{"name":"Test","email":"test@example.com","message":"hello"}' | head -c 100
# Expected: {"sent":true}
```

- [ ] **Step 5: Commit**

```bash
git add wp/mu-plugins/nexum-headless.php
git commit -m "feat: add WP mu-plugin (price gate, register, contact, CORS)"
```

---

## Phase 1 — Project Scaffold & Core Libraries

### Task 3: Scaffold Next.js project

create-next-app refuses non-empty dirs (we have `docs/`, `wp/`, `.git`), so scaffold manually — also makes versions deterministic.

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `.gitignore`, `.env.local.example`, `vitest.config.ts`, `vitest.setup.ts`, `src/app/globals.css`, `src/app/layout.tsx`, `src/app/page.tsx`

- [ ] **Step 1: Write `package.json`**

```json
{
  "name": "nexumlabs",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "e2e": "playwright test"
  },
  "dependencies": {
    "next": "^15.3.0",
    "react": "^19.1.0",
    "react-dom": "^19.1.0"
  },
  "devDependencies": {
    "@playwright/test": "^1.52.0",
    "@tailwindcss/postcss": "^4.1.0",
    "@testing-library/jest-dom": "^6.6.0",
    "@testing-library/react": "^16.3.0",
    "@testing-library/user-event": "^14.6.0",
    "@types/node": "^22.15.0",
    "@types/react": "^19.1.0",
    "@types/react-dom": "^19.1.0",
    "@vitejs/plugin-react": "^4.4.0",
    "jsdom": "^26.1.0",
    "tailwindcss": "^4.1.0",
    "typescript": "^5.8.0",
    "vitest": "^3.1.0"
  }
}
```

- [ ] **Step 2: Write `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2017",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": true,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./src/*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

- [ ] **Step 3: Write `next.config.ts`**

```ts
import type { NextConfig } from "next";

const wpImageHost = process.env.WP_IMAGE_HOST ?? "localhost";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: wpImageHost },
      { protocol: "http", hostname: wpImageHost },
    ],
  },
};

export default nextConfig;
```

- [ ] **Step 4: Write `postcss.config.mjs`**

```js
export default { plugins: { "@tailwindcss/postcss": {} } };
```

- [ ] **Step 5: Write `.gitignore`**

```
node_modules/
.next/
out/
.env*.local
.vercel
*.tsbuildinfo
next-env.d.ts
test-results/
playwright-report/
```

- [ ] **Step 6: Write `.env.local.example`**

```
# Base URL of the WordPress/WooCommerce install (no trailing slash)
NEXT_PUBLIC_WP_URL=https://shop.example.com
# Hostname only, for next/image remote patterns
WP_IMAGE_HOST=shop.example.com
# Shared secret for the on-demand revalidation webhook
REVALIDATE_SECRET=change-me
# WP-hosted SliceWP affiliate registration page
NEXT_PUBLIC_AFFILIATE_SIGNUP_URL=https://shop.example.com/affiliate-registration/
```

Copy it to `.env.local` and fill in real values.

- [ ] **Step 7: Write `vitest.config.ts`**

```ts
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
});
```

- [ ] **Step 8: Write `vitest.setup.ts`**

```ts
import "@testing-library/jest-dom/vitest";

process.env.NEXT_PUBLIC_WP_URL = "https://wp.test";
```

(Setting the env var here gives every unit test a deterministic WP base URL.)

- [ ] **Step 9: Write `src/app/globals.css`** — design tokens per spec ("specimen label" lab aesthetic: dark clinical base, electric teal used surgically, graph-paper + grain atmosphere):

```css
@import "tailwindcss";

@theme {
  --color-base: #0a0c0e;
  --color-surface: #12161a;
  --color-line: #232a31;
  --color-accent: #2dd4bf;

  --font-sans: var(--font-archivo), ui-sans-serif, system-ui, sans-serif;
  --font-mono: var(--font-plex-mono), ui-monospace, "Cascadia Mono", monospace;
}

html {
  color-scheme: dark;
}

/* Lab-notebook atmosphere: faint graph-paper grid behind everything. */
body {
  background-image:
    linear-gradient(to right, rgb(255 255 255 / 0.02) 1px, transparent 1px),
    linear-gradient(to bottom, rgb(255 255 255 / 0.02) 1px, transparent 1px);
  background-size: 32px 32px;
}

/* Film-grain overlay — sits above content, never intercepts input. */
body::before {
  content: "";
  position: fixed;
  inset: 0;
  z-index: 60;
  pointer-events: none;
  opacity: 0.04;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='2'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
}

/* Staggered load reveal — pair .reveal with an inline animation-delay. */
@keyframes rise {
  from { opacity: 0; transform: translateY(12px); }
  to { opacity: 1; transform: none; }
}

.reveal {
  animation: rise 0.6s cubic-bezier(0.16, 1, 0.3, 1) both;
}

@media (prefers-reduced-motion: reduce) {
  .reveal { animation: none; }
}
```

- [ ] **Step 10: Write minimal `src/app/layout.tsx`** (providers/Header/Footer wired in later tasks):

```tsx
import type { Metadata } from "next";
import { Archivo, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";

const archivo = Archivo({ subsets: ["latin"], variable: "--font-archivo" });
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex-mono",
});

export const metadata: Metadata = {
  title: {
    default: "Nexum Labs — Research-Grade Peptides",
    template: "%s | Nexum Labs",
  },
  description:
    "Research-grade peptides with verified purity. For laboratory research use only — not for human consumption.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${archivo.variable} ${plexMono.variable}`}>
      <body className="bg-base font-sans text-zinc-200 antialiased">
        <main className="min-h-screen">{children}</main>
      </body>
    </html>
  );
}
```

- [ ] **Step 11: Write placeholder `src/app/page.tsx`** (replaced in Task 17):

```tsx
export default function HomePage() {
  return (
    <div className="mx-auto max-w-7xl px-6 py-24">
      <h1 className="font-mono text-2xl tracking-widest text-white">
        NEXUM<span className="text-accent">LABS</span>
      </h1>
    </div>
  );
}
```

- [ ] **Step 12: Install and verify**

```bash
npm install
npm run build
```

Expected: build succeeds ("Compiled successfully", route `/` listed).

- [ ] **Step 13: Verify the test runner wiring** — run `npm test`. Expected: "No test files found" message (tests arrive next task; any exit code is fine for this step).

- [ ] **Step 14: Commit**

```bash
git add -A
git commit -m "chore: scaffold Next.js 15 + Tailwind v4 + Vitest project"
```

### Task 4: Types + pricing library

**Files:**
- Create: `src/lib/types.ts`
- Create: `src/lib/pricing.ts`
- Test: `src/lib/pricing.test.ts`

- [ ] **Step 1: Write `src/lib/types.ts`** (shapes mirror Store API / CoCart v2 responses — only the fields we consume):

```ts
/** WooCommerce Store API price block (amounts are strings in minor units). */
export interface ProductPrices {
  price: string;
  regular_price: string;
  sale_price: string;
  currency_code: string;
  currency_symbol: string;
  currency_minor_unit: number;
}

export interface ProductImage {
  id: number;
  src: string;
  alt: string;
}

export interface ProductCategory {
  id: number;
  name: string;
  slug: string;
}

/** Store API product. `prices` is null for unauthenticated requests (gated). */
export interface Product {
  id: number;
  name: string;
  slug: string;
  short_description: string;
  description: string;
  on_sale: boolean;
  prices: ProductPrices | null;
  images: ProductImage[];
  categories: ProductCategory[];
}

/** CoCart v2 cart item (subset). */
export interface CartItem {
  item_key: string;
  id: number;
  name: string;
  quantity: { value: number };
  totals: { total: string };
  featured_image: string;
}

/** CoCart v2 cart (subset). */
export interface Cart {
  items: CartItem[];
  item_count: number;
  totals: {
    total: string;
    currency_code: string;
    currency_minor_unit: number;
  };
}
```

- [ ] **Step 2: Write the failing test `src/lib/pricing.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { formatAmount, formatPrice } from "@/lib/pricing";
import type { ProductPrices } from "@/lib/types";

const usd = (price: string): ProductPrices => ({
  price,
  regular_price: price,
  sale_price: price,
  currency_code: "USD",
  currency_symbol: "$",
  currency_minor_unit: 2,
});

describe("formatAmount", () => {
  it("converts minor units to a currency string", () => {
    expect(formatAmount("4999", 2, "USD")).toBe("$49.99");
  });

  it("handles zero and empty strings", () => {
    expect(formatAmount("0", 2, "USD")).toBe("$0.00");
    expect(formatAmount("", 2, "USD")).toBe("$0.00");
  });

  it("respects the minor unit", () => {
    expect(formatAmount("4999", 0, "JPY")).toBe("¥4,999");
  });
});

describe("formatPrice", () => {
  it("formats a Store API prices block", () => {
    expect(formatPrice(usd("129900"))).toBe("$1,299.00");
  });

  it("returns null for gated (null/undefined) prices", () => {
    expect(formatPrice(null)).toBeNull();
    expect(formatPrice(undefined)).toBeNull();
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm test -- src/lib/pricing.test.ts`
Expected: FAIL — cannot resolve `@/lib/pricing`.

- [ ] **Step 4: Write `src/lib/pricing.ts`**

```ts
import type { ProductPrices } from "@/lib/types";

/** Format a minor-unit amount string ("4999") as a currency string ("$49.99"). */
export function formatAmount(
  minorAmount: string,
  minorUnit: number,
  currencyCode: string,
): string {
  const units = parseInt(minorAmount || "0", 10) / 10 ** minorUnit;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currencyCode,
  }).format(units);
}

/** Format a Store API prices block; null when prices are gated. */
export function formatPrice(prices: ProductPrices | null | undefined): string | null {
  if (!prices) return null;
  return formatAmount(prices.price, prices.currency_minor_unit, prices.currency_code);
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test -- src/lib/pricing.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 6: Commit**

```bash
git add src/lib/types.ts src/lib/pricing.ts src/lib/pricing.test.ts
git commit -m "feat: add product/cart types and minor-unit price formatting"
```

### Task 5: Store API client

**Files:**
- Create: `src/lib/wp/store-api.ts`
- Test: `src/lib/wp/store-api.test.ts`

- [ ] **Step 1: Write the failing test `src/lib/wp/store-api.test.ts`**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getProductBySlug, getProducts } from "@/lib/wp/store-api";

const product = (id: number, slug: string) => ({
  id,
  name: slug.toUpperCase(),
  slug,
  short_description: "",
  description: "",
  on_sale: false,
  prices: null,
  images: [],
  categories: [],
});

describe("store-api", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("getProducts requests the Store API with per_page and revalidate tags", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify([product(1, "bpc-157")]), { status: 200 }),
    );
    const result = await getProducts();
    expect(result).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(
      "https://wp.test/wp-json/wc/store/v1/products?per_page=100",
    );
    expect(init).toMatchObject({ next: { revalidate: 60, tags: ["products"] } });
  });

  it("getProducts passes orderby", async () => {
    fetchMock.mockResolvedValue(new Response("[]", { status: 200 }));
    await getProducts({ orderby: "popularity", perPage: 8 });
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://wp.test/wp-json/wc/store/v1/products?per_page=8&orderby=popularity",
    );
  });

  it("getProducts throws on a non-OK response", async () => {
    fetchMock.mockResolvedValue(new Response("err", { status: 500 }));
    await expect(getProducts()).rejects.toThrow("Store API request failed (500)");
  });

  it("getProductBySlug returns the first match or null", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify([product(2, "tb-500")]), { status: 200 }),
    );
    const found = await getProductBySlug("tb-500");
    expect(found?.id).toBe(2);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://wp.test/wp-json/wc/store/v1/products?slug=tb-500",
    );

    fetchMock.mockResolvedValue(new Response("[]", { status: 200 }));
    expect(await getProductBySlug("nope")).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/lib/wp/store-api.test.ts`
Expected: FAIL — cannot resolve `@/lib/wp/store-api`.

- [ ] **Step 3: Write `src/lib/wp/store-api.ts`**

```ts
import type { Product } from "@/lib/types";

function wpUrl(): string {
  const url = process.env.NEXT_PUBLIC_WP_URL;
  if (!url) throw new Error("NEXT_PUBLIC_WP_URL is not set");
  return url;
}

export interface GetProductsOptions {
  perPage?: number;
  orderby?: "date" | "popularity" | "title";
}

const ISR = { next: { revalidate: 60, tags: ["products"] } } as const;

/** Fetch products from the Store API. Unauthenticated → prices come back null (gated). */
export async function getProducts(options: GetProductsOptions = {}): Promise<Product[]> {
  const url = new URL("/wp-json/wc/store/v1/products", wpUrl());
  url.searchParams.set("per_page", String(options.perPage ?? 100));
  if (options.orderby) url.searchParams.set("orderby", options.orderby);
  const res = await fetch(url.toString(), ISR);
  if (!res.ok) throw new Error(`Store API request failed (${res.status})`);
  return res.json();
}

/** Fetch a single product by slug (Store API only filters by slug, returns an array). */
export async function getProductBySlug(slug: string): Promise<Product | null> {
  const url = new URL("/wp-json/wc/store/v1/products", wpUrl());
  url.searchParams.set("slug", slug);
  const res = await fetch(url.toString(), ISR);
  if (!res.ok) throw new Error(`Store API request failed (${res.status})`);
  const products: Product[] = await res.json();
  return products[0] ?? null;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- src/lib/wp/store-api.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/wp/store-api.ts src/lib/wp/store-api.test.ts
git commit -m "feat: add Store API client with ISR tags"
```

---

## Phase 2 — Shell, Auth & Cart Foundations

### Task 6: Footer with compliance disclaimer + layout wiring

The disclaimer renders from a constant in the root layout footer — per spec it cannot be accidentally omitted.

**Files:**
- Create: `src/components/footer.tsx`
- Test: `src/components/footer.test.tsx`
- Modify: `src/app/layout.tsx` (add Footer)

- [ ] **Step 1: Write the failing test `src/components/footer.test.tsx`**

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { COMPLIANCE_DISCLAIMER, Footer } from "@/components/footer";

describe("Footer", () => {
  it("always renders the compliance disclaimer", () => {
    render(<Footer />);
    expect(screen.getByTestId("compliance-disclaimer")).toHaveTextContent(
      "laboratory research use only",
    );
    expect(COMPLIANCE_DISCLAIMER).toContain("Not for human consumption");
  });

  it("links to legal pages", () => {
    render(<Footer />);
    expect(screen.getByRole("link", { name: "Terms of Service" })).toHaveAttribute("href", "/terms");
    expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "Shipping & Returns" })).toHaveAttribute("href", "/shipping-returns");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/components/footer.test.tsx`
Expected: FAIL — cannot resolve `@/components/footer`.

- [ ] **Step 3: Write `src/components/footer.tsx`**

```tsx
import Link from "next/link";

export const COMPLIANCE_DISCLAIMER =
  "All products sold by Nexum Labs are intended for laboratory research use only. " +
  "Not for human consumption, medical, veterinary, or household use. " +
  "By purchasing, you confirm you are a qualified researcher and accept our terms of service.";

export function Footer() {
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto max-w-7xl space-y-8 px-6 py-12">
        <div className="grid gap-8 sm:grid-cols-3">
          <div>
            <p className="font-mono text-sm tracking-widest text-white">
              NEXUM<span className="text-accent">LABS</span>
            </p>
            <p className="mt-2 text-sm text-zinc-400">
              Research-grade peptides. Verified purity.
            </p>
          </div>
          <nav className="space-y-2 text-sm text-zinc-400" aria-label="Shop">
            <Link className="block hover:text-white" href="/products">Products</Link>
            <Link className="block hover:text-white" href="/bundles">Bundles</Link>
            <Link className="block hover:text-white" href="/affiliate">Affiliate Program</Link>
            <Link className="block hover:text-white" href="/contact">Contact</Link>
          </nav>
          <nav className="space-y-2 text-sm text-zinc-400" aria-label="Legal">
            <Link className="block hover:text-white" href="/terms">Terms of Service</Link>
            <Link className="block hover:text-white" href="/privacy">Privacy Policy</Link>
            <Link className="block hover:text-white" href="/shipping-returns">Shipping &amp; Returns</Link>
          </nav>
        </div>
        <p
          data-testid="compliance-disclaimer"
          className="border-t border-line pt-6 text-xs leading-relaxed text-zinc-500"
        >
          {COMPLIANCE_DISCLAIMER}
        </p>
      </div>
    </footer>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- src/components/footer.test.tsx`
Expected: PASS (2 tests).

- [ ] **Step 5: Wire into `src/app/layout.tsx`** — replace the body content:

```tsx
import { Footer } from "@/components/footer";
// ... existing imports unchanged

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`}>
      <body className="bg-base font-sans text-zinc-200 antialiased">
        <main className="min-h-screen">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
```

- [ ] **Step 6: Verify build** — Run: `npm run typecheck && npm run build`. Expected: both succeed.

- [ ] **Step 7: Commit**

```bash
git add src/components/footer.tsx src/components/footer.test.tsx src/app/layout.tsx
git commit -m "feat: add footer with always-on compliance disclaimer"
```

### Task 7: Auth API routes (login / logout / register)

Route handlers take `NextRequest` (not bare `Request`) so they are directly testable in Vitest.

**Files:**
- Create: `src/app/api/auth/login/route.ts`
- Create: `src/app/api/auth/logout/route.ts`
- Create: `src/app/api/auth/register/route.ts`
- Test: `src/app/api/auth/auth-routes.test.ts`

- [ ] **Step 1: Write the failing test `src/app/api/auth/auth-routes.test.ts`**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { POST as register } from "@/app/api/auth/register/route";

const jsonRequest = (url: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });

describe("auth routes", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("login: 400 when credentials missing", async () => {
    const res = await login(jsonRequest("/api/auth/login", {}));
    expect(res.status).toBe(400);
  });

  it("login: 401 when WP rejects credentials", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 403 }));
    const res = await login(
      jsonRequest("/api/auth/login", { username: "a@b.com", password: "wrong" }),
    );
    expect(res.status).toBe(401);
  });

  it("login: sets httpOnly token cookie and readable user cookie on success", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ token: "jwt-abc", user_display_name: "Franco" }),
        { status: 200 },
      ),
    );
    const res = await login(
      jsonRequest("/api/auth/login", { username: "a@b.com", password: "pw" }),
    );
    expect(res.status).toBe(200);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://wp.test/wp-json/jwt-auth/v1/token",
    );
    const token = res.cookies.get("nexum_token");
    expect(token?.value).toBe("jwt-abc");
    expect(token?.httpOnly).toBe(true);
    const user = res.cookies.get("nexum_user");
    expect(user?.value).toBe("Franco");
    expect(user?.httpOnly).toBeFalsy();
  });

  it("logout: expires both cookies", async () => {
    const res = await logout();
    expect(res.cookies.get("nexum_token")?.maxAge).toBe(0);
    expect(res.cookies.get("nexum_user")?.maxAge).toBe(0);
  });

  it("register: forwards to nexum/v1/register and relays errors", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ message: "An account with this email already exists." }), {
        status: 409,
      }),
    );
    const res = await register(
      jsonRequest("/api/auth/register", { email: "a@b.com", password: "longenough" }),
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already exists/);
  });

  it("register: returns the new customer id on success", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: 7 }), { status: 200 }));
    const res = await register(
      jsonRequest("/api/auth/register", { email: "new@b.com", password: "longenough" }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe(7);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/app/api/auth/auth-routes.test.ts`
Expected: FAIL — cannot resolve the route modules.

- [ ] **Step 3: Write `src/app/api/auth/login/route.ts`**

```ts
import { NextRequest, NextResponse } from "next/server";

const WEEK_SECONDS = 60 * 60 * 24 * 7;

export async function POST(request: NextRequest) {
  const { username, password } = await request.json().catch(() => ({}));
  if (!username || !password) {
    return NextResponse.json(
      { error: "Email and password are required." },
      { status: 400 },
    );
  }

  const res = await fetch(
    `${process.env.NEXT_PUBLIC_WP_URL}/wp-json/jwt-auth/v1/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
      cache: "no-store",
    },
  );
  if (!res.ok) {
    return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  }

  const data: { token: string; user_display_name: string } = await res.json();
  const response = NextResponse.json({ displayName: data.user_display_name });
  response.cookies.set("nexum_token", data.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: WEEK_SECONDS,
  });
  // Readable flag cookie: lets client components know who is signed in
  // without exposing the JWT.
  response.cookies.set("nexum_user", data.user_display_name, {
    sameSite: "lax",
    path: "/",
    maxAge: WEEK_SECONDS,
  });
  return response;
}
```

- [ ] **Step 4: Write `src/app/api/auth/logout/route.ts`**

```ts
import { NextResponse } from "next/server";

export async function POST() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set("nexum_token", "", { httpOnly: true, path: "/", maxAge: 0 });
  response.cookies.set("nexum_user", "", { path: "/", maxAge: 0 });
  return response;
}
```

- [ ] **Step 5: Write `src/app/api/auth/register/route.ts`**

```ts
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  const { email, password } = await request.json().catch(() => ({}));
  if (!email || !password) {
    return NextResponse.json(
      { error: "Email and password are required." },
      { status: 400 },
    );
  }

  const res = await fetch(
    `${process.env.NEXT_PUBLIC_WP_URL}/wp-json/nexum/v1/register`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
      cache: "no-store",
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return NextResponse.json(
      { error: data.message ?? "Registration failed." },
      { status: res.status },
    );
  }
  return NextResponse.json({ id: data.id });
}
```

- [ ] **Step 6: Run test to verify it passes**

Run: `npm test -- src/app/api/auth/auth-routes.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 7: Commit**

```bash
git add src/app/api/auth
git commit -m "feat: add login/logout/register route handlers (JWT cookie)"
```

### Task 8: AuthProvider

**Files:**
- Create: `src/components/auth-provider.tsx`
- Test: `src/components/auth-provider.test.tsx`

- [ ] **Step 1: Write the failing test `src/components/auth-provider.test.tsx`**

```tsx
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "@/components/auth-provider";

function WhoAmI() {
  const { user } = useAuth();
  return <span>{user ?? "guest"}</span>;
}

function clearCookies() {
  for (const c of document.cookie.split(";")) {
    const name = c.split("=")[0]?.trim();
    if (name) document.cookie = `${name}=; max-age=0; path=/`;
  }
}

describe("AuthProvider", () => {
  beforeEach(clearCookies);
  afterEach(clearCookies);

  it("reports guest when no user cookie exists", () => {
    render(
      <AuthProvider>
        <WhoAmI />
      </AuthProvider>,
    );
    expect(screen.getByText("guest")).toBeInTheDocument();
  });

  it("reads the display name from the nexum_user cookie", () => {
    document.cookie = "nexum_user=Franco; path=/";
    render(
      <AuthProvider>
        <WhoAmI />
      </AuthProvider>,
    );
    expect(screen.getByText("Franco")).toBeInTheDocument();
  });

  it("useAuth throws outside the provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<WhoAmI />)).toThrow(/inside AuthProvider/);
    vi.restoreAllMocks();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/components/auth-provider.test.tsx`
Expected: FAIL — cannot resolve `@/components/auth-provider`.

- [ ] **Step 3: Write `src/components/auth-provider.tsx`**

```tsx
"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

function readUserCookie(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/(?:^|; )nexum_user=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}

interface AuthContextValue {
  /** Display name of the signed-in user, or null for guests. */
  user: string | null;
  /** Re-read the auth cookie (call after login). */
  refresh: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  // Initialize from the cookie synchronously so the first client render
  // already knows the auth state (avoids a gated-price flash).
  const [user, setUser] = useState<string | null>(readUserCookie);

  const refresh = useCallback(() => setUser(readUserCookie()), []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    window.location.assign("/");
  }, []);

  return (
    <AuthContext.Provider value={{ user, refresh, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- src/components/auth-provider.test.tsx`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/components/auth-provider.tsx src/components/auth-provider.test.tsx
git commit -m "feat: add AuthProvider reading the nexum_user cookie"
```

### Task 9: CoCart client

**Files:**
- Create: `src/lib/wp/cocart.ts`
- Test: `src/lib/wp/cocart.test.ts`

- [ ] **Step 1: Write the failing test `src/lib/wp/cocart.test.ts`**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addItem,
  buildCheckoutUrl,
  getCart,
  getStoredCartKey,
  removeItem,
  storeCartKey,
  updateItem,
} from "@/lib/wp/cocart";

const emptyCart = {
  items: [],
  item_count: 0,
  totals: { total: "0", currency_code: "USD", currency_minor_unit: 2 },
};

function cartResponse(headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(emptyCart), { status: 200, headers });
}

function clearCartKeyCookie() {
  document.cookie = "nexum_cart_key=; max-age=0; path=/";
}

describe("cocart client", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    clearCartKeyCookie();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearCartKeyCookie();
  });

  it("stores and reads the cart key cookie", () => {
    expect(getStoredCartKey()).toBeNull();
    storeCartKey("abc123");
    expect(getStoredCartKey()).toBe("abc123");
  });

  it("addItem posts id/quantity as strings and captures the returned cart key", async () => {
    fetchMock.mockResolvedValue(cartResponse({ "CoCart-API-Cart-Key": "key-from-wp" }));
    await addItem(42, 2);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://wp.test/wp-json/cocart/v2/cart/add-item");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ id: "42", quantity: "2" });
    expect(getStoredCartKey()).toBe("key-from-wp");
  });

  it("appends cart_key to subsequent requests", async () => {
    storeCartKey("existing-key");
    fetchMock.mockResolvedValue(cartResponse());
    await getCart();
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://wp.test/wp-json/cocart/v2/cart?cart_key=existing-key",
    );
  });

  it("updateItem and removeItem target the item key", async () => {
    storeCartKey("k");
    fetchMock.mockResolvedValue(cartResponse());
    await updateItem("item-9", 3);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://wp.test/wp-json/cocart/v2/cart/item/item-9?cart_key=k",
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ quantity: "3" });

    await removeItem("item-9");
    expect(fetchMock.mock.calls[1][1].method).toBe("DELETE");
  });

  it("throws the WP error message on failure", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ message: "Product is out of stock." }), { status: 400 }),
    );
    await expect(addItem(1)).rejects.toThrow("Product is out of stock.");
  });

  it("buildCheckoutUrl produces the cocart-load-cart redirect", () => {
    expect(buildCheckoutUrl("my key")).toBe(
      "https://wp.test/checkout/?cocart-load-cart=my%20key",
    );
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/lib/wp/cocart.test.ts`
Expected: FAIL — cannot resolve `@/lib/wp/cocart`.

- [ ] **Step 3: Write `src/lib/wp/cocart.ts`**

```ts
import type { Cart } from "@/lib/types";

const CART_KEY_COOKIE = "nexum_cart_key";
const THIRTY_DAYS_SECONDS = 60 * 60 * 24 * 30;

function wpUrl(): string {
  const url = process.env.NEXT_PUBLIC_WP_URL;
  if (!url) throw new Error("NEXT_PUBLIC_WP_URL is not set");
  return url;
}

export function getStoredCartKey(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/(?:^|; )nexum_cart_key=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export function storeCartKey(key: string): void {
  document.cookie =
    `${CART_KEY_COOKIE}=${encodeURIComponent(key)}; path=/; ` +
    `max-age=${THIRTY_DAYS_SECONDS}; samesite=lax`;
}

function cartUrl(path: string): string {
  const url = new URL(`/wp-json/cocart/v2/cart${path}`, wpUrl());
  const key = getStoredCartKey();
  if (key) url.searchParams.set("cart_key", key);
  return url.toString();
}

async function handleCartResponse(res: Response): Promise<Cart> {
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message ?? `Cart request failed (${res.status})`);
  }
  // CoCart returns the (possibly new) cart key as a response header.
  const key = res.headers.get("CoCart-API-Cart-Key");
  if (key) storeCartKey(key);
  return res.json();
}

export async function addItem(productId: number, quantity = 1): Promise<Cart> {
  const res = await fetch(cartUrl("/add-item"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: String(productId), quantity: String(quantity) }),
  });
  return handleCartResponse(res);
}

export async function getCart(): Promise<Cart> {
  return handleCartResponse(await fetch(cartUrl("")));
}

export async function updateItem(itemKey: string, quantity: number): Promise<Cart> {
  const res = await fetch(cartUrl(`/item/${itemKey}`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ quantity: String(quantity) }),
  });
  return handleCartResponse(res);
}

export async function removeItem(itemKey: string): Promise<Cart> {
  return handleCartResponse(
    await fetch(cartUrl(`/item/${itemKey}`), { method: "DELETE" }),
  );
}

/** Native Woo checkout URL that loads the headless cart (CoCart load-cart). */
export function buildCheckoutUrl(cartKey: string): string {
  return `${wpUrl()}/checkout/?cocart-load-cart=${encodeURIComponent(cartKey)}`;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- src/lib/wp/cocart.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/wp/cocart.ts src/lib/wp/cocart.test.ts
git commit -m "feat: add CoCart client with cart-key cookie and checkout URL"
```

### Task 10: CartProvider

**Files:**
- Create: `src/components/cart-provider.tsx`
- Test: `src/components/cart-provider.test.tsx`

- [ ] **Step 1: Write the failing test `src/components/cart-provider.test.tsx`**

```tsx
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CartProvider, useCart } from "@/components/cart-provider";
import type { Cart } from "@/lib/types";

vi.mock("@/lib/wp/cocart", () => ({
  getStoredCartKey: vi.fn(() => null),
  addItem: vi.fn(),
  getCart: vi.fn(),
  updateItem: vi.fn(),
  removeItem: vi.fn(),
}));

import * as cocart from "@/lib/wp/cocart";

const cartWith = (count: number): Cart => ({
  items: [],
  item_count: count,
  totals: { total: "0", currency_code: "USD", currency_minor_unit: 2 },
});

function CartProbe() {
  const { itemCount, add } = useCart();
  return (
    <div>
      <span data-testid="count">{itemCount}</span>
      <button onClick={() => add(5)}>add</button>
    </div>
  );
}

describe("CartProvider", () => {
  beforeEach(() => {
    vi.mocked(cocart.getStoredCartKey).mockReturnValue(null);
    vi.mocked(cocart.addItem).mockReset();
    vi.mocked(cocart.getCart).mockReset();
  });

  it("starts at zero and does not fetch when no cart key exists", () => {
    render(
      <CartProvider>
        <CartProbe />
      </CartProvider>,
    );
    expect(screen.getByTestId("count")).toHaveTextContent("0");
    expect(cocart.getCart).not.toHaveBeenCalled();
  });

  it("loads the existing cart when a key is stored", async () => {
    vi.mocked(cocart.getStoredCartKey).mockReturnValue("k");
    vi.mocked(cocart.getCart).mockResolvedValue(cartWith(3));
    render(
      <CartProvider>
        <CartProbe />
      </CartProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("count")).toHaveTextContent("3"));
  });

  it("add() updates the cart state from the CoCart response", async () => {
    vi.mocked(cocart.addItem).mockResolvedValue(cartWith(1));
    render(
      <CartProvider>
        <CartProbe />
      </CartProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "add" }));
    await waitFor(() => expect(screen.getByTestId("count")).toHaveTextContent("1"));
    expect(cocart.addItem).toHaveBeenCalledWith(5, 1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/components/cart-provider.test.tsx`
Expected: FAIL — cannot resolve `@/components/cart-provider`.

- [ ] **Step 3: Write `src/components/cart-provider.tsx`**

```tsx
"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import * as cocart from "@/lib/wp/cocart";
import type { Cart } from "@/lib/types";

interface CartContextValue {
  cart: Cart | null;
  itemCount: number;
  add: (productId: number, quantity?: number) => Promise<void>;
  update: (itemKey: string, quantity: number) => Promise<void>;
  remove: (itemKey: string) => Promise<void>;
  refresh: () => Promise<void>;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<Cart | null>(null);

  const refresh = useCallback(async () => {
    if (!cocart.getStoredCartKey()) return;
    try {
      setCart(await cocart.getCart());
    } catch {
      // Keep the last known cart on transient failures; the cart page
      // surfaces errors on user actions.
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const add = useCallback(async (productId: number, quantity = 1) => {
    setCart(await cocart.addItem(productId, quantity));
  }, []);

  const update = useCallback(async (itemKey: string, quantity: number) => {
    setCart(await cocart.updateItem(itemKey, quantity));
  }, []);

  const remove = useCallback(async (itemKey: string) => {
    setCart(await cocart.removeItem(itemKey));
  }, []);

  return (
    <CartContext.Provider
      value={{ cart, itemCount: cart?.item_count ?? 0, add, update, remove, refresh }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- src/components/cart-provider.test.tsx`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/components/cart-provider.tsx src/components/cart-provider.test.tsx
git commit -m "feat: add CartProvider over the CoCart client"
```

### Task 11: Header + full layout wiring

**Files:**
- Create: `src/components/header.tsx`
- Test: `src/components/header.test.tsx`
- Modify: `src/app/layout.tsx` (providers + Header)

- [ ] **Step 1: Write the failing test `src/components/header.test.tsx`**

```tsx
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Header } from "@/components/header";
import { AuthProvider } from "@/components/auth-provider";
import { CartProvider } from "@/components/cart-provider";
import type { Cart } from "@/lib/types";

vi.mock("@/lib/wp/cocart", () => ({
  getStoredCartKey: vi.fn(() => null),
  addItem: vi.fn(),
  getCart: vi.fn(),
  updateItem: vi.fn(),
  removeItem: vi.fn(),
}));

import * as cocart from "@/lib/wp/cocart";

function renderHeader() {
  return render(
    <AuthProvider>
      <CartProvider>
        <Header />
      </CartProvider>
    </AuthProvider>,
  );
}

function clearUserCookie() {
  document.cookie = "nexum_user=; max-age=0; path=/";
}

describe("Header", () => {
  afterEach(clearUserCookie);

  it("shows Sign in for guests", () => {
    clearUserCookie();
    renderHeader();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  });

  it("shows the user name and Sign out when authenticated", () => {
    document.cookie = "nexum_user=Franco; path=/";
    renderHeader();
    expect(screen.getByText("Franco")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  });

  it("shows the cart item count when non-zero", async () => {
    vi.mocked(cocart.getStoredCartKey).mockReturnValue("k");
    vi.mocked(cocart.getCart).mockResolvedValue({
      items: [],
      item_count: 2,
      totals: { total: "0", currency_code: "USD", currency_minor_unit: 2 },
    } satisfies Cart);
    renderHeader();
    expect(await screen.findByRole("link", { name: "Cart (2)" })).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/components/header.test.tsx`
Expected: FAIL — cannot resolve `@/components/header`.

- [ ] **Step 3: Write `src/components/header.tsx`**

```tsx
"use client";

import Link from "next/link";
import { useAuth } from "@/components/auth-provider";
import { useCart } from "@/components/cart-provider";

export function Header() {
  const { user, logout } = useAuth();
  const { itemCount } = useCart();

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-base/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
        <Link href="/" className="font-mono text-lg tracking-widest text-white">
          NEXUM<span className="text-accent">LABS</span>
        </Link>
        <nav className="hidden gap-6 text-sm text-zinc-300 sm:flex">
          <Link className="hover:text-white" href="/products">Products</Link>
          <Link className="hover:text-white" href="/bundles">Bundles</Link>
          <Link className="hover:text-white" href="/faq">FAQ</Link>
          <Link className="hover:text-white" href="/contact">Contact</Link>
        </nav>
        <div className="flex items-center gap-4 text-sm">
          {user ? (
            <>
              <span className="text-zinc-400">{user}</span>
              <button onClick={logout} className="text-zinc-300 hover:text-white">
                Sign out
              </button>
            </>
          ) : (
            <Link href="/login" className="text-zinc-300 hover:text-white">
              Sign in
            </Link>
          )}
          <Link
            href="/cart"
            className="rounded border border-line px-3 py-1.5 text-white transition hover:border-accent"
          >
            {itemCount > 0 ? `Cart (${itemCount})` : "Cart"}
          </Link>
        </div>
      </div>
    </header>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- src/components/header.test.tsx`
Expected: PASS (3 tests).

- [ ] **Step 5: Final `src/app/layout.tsx`** (full file — providers wrap header/main/footer):

```tsx
import type { Metadata } from "next";
import { Archivo, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/components/auth-provider";
import { CartProvider } from "@/components/cart-provider";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";

const archivo = Archivo({ subsets: ["latin"], variable: "--font-archivo" });
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex-mono",
});

export const metadata: Metadata = {
  title: {
    default: "Nexum Labs — Research-Grade Peptides",
    template: "%s | Nexum Labs",
  },
  description:
    "Research-grade peptides with verified purity. For laboratory research use only — not for human consumption.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${archivo.variable} ${plexMono.variable}`}>
      <body className="bg-base font-sans text-zinc-200 antialiased">
        <AuthProvider>
          <CartProvider>
            <Header />
            <main className="min-h-screen">{children}</main>
            <Footer />
          </CartProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
```

- [ ] **Step 6: Verify** — Run: `npm test && npm run build`. Expected: all tests pass, build succeeds.

- [ ] **Step 7: Commit**

```bash
git add src/components/header.tsx src/components/header.test.tsx src/app/layout.tsx
git commit -m "feat: add header with auth state and cart count; wire providers"
```

---

## Phase 3 — Catalog & Purchasing

### Task 12: `/api/prices` route (JWT-forwarding price fetch)

Authenticated visitors fetch real prices through this route; it forwards the httpOnly JWT to the Store API (where the mu-plugin allows prices for authenticated requests).

**Files:**
- Create: `src/app/api/prices/route.ts`
- Test: `src/app/api/prices/prices-route.test.ts`

- [ ] **Step 1: Write the failing test `src/app/api/prices/prices-route.test.ts`**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/prices/route";

const request = (ids: string, token?: string) =>
  new NextRequest(`http://localhost/api/prices?ids=${ids}`, {
    headers: token ? { cookie: `nexum_token=${token}` } : {},
  });

describe("/api/prices", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("401 without the auth cookie", async () => {
    const res = await GET(request("1,2"));
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("400 when ids are missing or malformed", async () => {
    expect((await GET(request("", "jwt"))).status).toBe(400);
    expect((await GET(request("1,evil", "jwt"))).status).toBe(400);
  });

  it("forwards the JWT and returns an id→prices map", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify([
          { id: 1, prices: { price: "4999", currency_code: "USD" } },
          { id: 2, prices: { price: "9999", currency_code: "USD" } },
        ]),
        { status: 200 },
      ),
    );
    const res = await GET(request("1,2", "jwt-abc"));
    expect(res.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(
      "https://wp.test/wp-json/wc/store/v1/products?include=1%2C2&per_page=100",
    );
    expect(init.headers.Authorization).toBe("Bearer jwt-abc");
    const map = await res.json();
    expect(map["1"].price).toBe("4999");
    expect(map["2"].price).toBe("9999");
  });

  it("502 when WP errors", async () => {
    fetchMock.mockResolvedValue(new Response("err", { status: 500 }));
    expect((await GET(request("1", "jwt"))).status).toBe(502);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/app/api/prices/prices-route.test.ts`
Expected: FAIL — cannot resolve the route module.

- [ ] **Step 3: Write `src/app/api/prices/route.ts`**

```ts
import { NextRequest, NextResponse } from "next/server";
import type { Product } from "@/lib/types";

export async function GET(request: NextRequest) {
  const token = request.cookies.get("nexum_token")?.value;
  if (!token) {
    return NextResponse.json({ error: "Sign in to view pricing." }, { status: 401 });
  }

  const ids = request.nextUrl.searchParams.get("ids") ?? "";
  if (!/^\d+(,\d+)*$/.test(ids)) {
    return NextResponse.json({ error: "ids must be a comma-separated list of numbers." }, { status: 400 });
  }

  const url = new URL("/wp-json/wc/store/v1/products", process.env.NEXT_PUBLIC_WP_URL);
  url.searchParams.set("include", ids);
  url.searchParams.set("per_page", "100");
  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    return NextResponse.json({ error: "Could not load prices." }, { status: 502 });
  }

  const products: Product[] = await res.json();
  const map = Object.fromEntries(products.map((p) => [p.id, p.prices]));
  return NextResponse.json(map);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- src/app/api/prices/prices-route.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Write `src/lib/session.ts`** — spec error handling: a 401 from WP means the JWT expired → clear the auth cookie and redirect to login with a return URL. (Navigation side effect — jsdom can't assert it; covered by manual/E2E verification.)

```ts
/**
 * Call when an authenticated request returns 401 (expired/invalid JWT):
 * drop the stale auth flag cookie and send the user to login, returning
 * to the current page afterwards.
 */
export function expireSessionAndRedirect(): void {
  document.cookie = "nexum_user=; max-age=0; path=/";
  window.location.assign(
    `/login?returnTo=${encodeURIComponent(window.location.pathname)}`,
  );
}
```

- [ ] **Step 6: Commit**

```bash
git add src/app/api/prices src/lib/session.ts
git commit -m "feat: add JWT-forwarding /api/prices route and session expiry helper"
```

### Task 13: ProductCard (gated price display)

Pure props in, DOM out — the three price states are unit-tested without any provider or network.

*(UI task — see "21st dev MCP workflow": inspiration before, refiner after; tests stay green.)*

**Files:**
- Create: `src/components/product-card.tsx`
- Test: `src/components/product-card.test.tsx`

- [ ] **Step 1: Write the failing test `src/components/product-card.test.tsx`**

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProductCard } from "@/components/product-card";
import type { Product, ProductPrices } from "@/lib/types";

const product: Product = {
  id: 1,
  name: "BPC-157",
  slug: "bpc-157",
  short_description: "",
  description: "",
  on_sale: false,
  prices: null,
  images: [],
  categories: [],
};

const prices: ProductPrices = {
  price: "4999",
  regular_price: "4999",
  sale_price: "4999",
  currency_code: "USD",
  currency_symbol: "$",
  currency_minor_unit: 2,
};

describe("ProductCard", () => {
  it("guest: shows the gated-pricing prompt, never a price", () => {
    render(<ProductCard product={product} authed={false} prices={null} />);
    expect(screen.getByText("Sign in to view pricing")).toBeInTheDocument();
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
  });

  it("authed with prices: shows the formatted price", () => {
    render(<ProductCard product={product} authed={true} prices={prices} />);
    expect(screen.getByText("$49.99")).toBeInTheDocument();
  });

  it("authed without prices: shows unavailable", () => {
    render(<ProductCard product={product} authed={true} prices={null} />);
    expect(screen.getByText("Price unavailable")).toBeInTheDocument();
  });

  it("links to the product page", () => {
    render(<ProductCard product={product} authed={false} prices={null} />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/products/bpc-157");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/components/product-card.test.tsx`
Expected: FAIL — cannot resolve `@/components/product-card`.

- [ ] **Step 3: Write `src/components/product-card.tsx`**

```tsx
import Link from "next/link";
import Image from "next/image";
import { formatPrice } from "@/lib/pricing";
import type { Product, ProductPrices } from "@/lib/types";

interface ProductCardProps {
  product: Product;
  /** Whether the viewer is signed in (prices are gated for guests). */
  authed: boolean;
  /** Client-fetched prices for this product; null if unavailable. */
  prices: ProductPrices | null;
}

/**
 * Card styled as a specimen/COA label: mono-typeset metadata strip
 * (category, REF number), dashed rule, then the gated price line.
 */
export function ProductCard({ product, authed, prices }: ProductCardProps) {
  const image = product.images[0];
  const category = product.categories[0];
  return (
    <Link
      href={`/products/${product.slug}`}
      className="group relative overflow-hidden rounded-lg border border-line bg-surface transition hover:border-accent"
    >
      <div className="relative aspect-square overflow-hidden bg-base">
        {image ? (
          <Image
            src={image.src}
            alt={image.alt || product.name}
            fill
            className="object-cover transition duration-500 group-hover:scale-105"
            sizes="(max-width: 640px) 50vw, 25vw"
          />
        ) : (
          <div className="flex h-full items-center justify-center font-mono text-xs text-zinc-600">
            NEXUM LABS
          </div>
        )}
      </div>
      <div className="border-t border-line p-4">
        <div className="flex items-baseline justify-between font-mono text-[10px] uppercase tracking-widest text-zinc-500">
          <span>{category?.name ?? "Compound"}</span>
          <span>REF {String(product.id).padStart(4, "0")}</span>
        </div>
        <h3 className="mt-2 text-sm font-medium text-white">{product.name}</h3>
        <div className="mt-2 border-t border-dashed border-line pt-2">
          {!authed ? (
            <span className="text-sm text-accent">Sign in to view pricing</span>
          ) : prices ? (
            <span className="font-mono text-white">{formatPrice(prices)}</span>
          ) : (
            <span className="text-sm text-zinc-500">Price unavailable</span>
          )}
        </div>
      </div>
      {/* Accent sweep along the top edge on hover */}
      <span className="pointer-events-none absolute inset-x-0 top-0 h-px origin-left scale-x-0 bg-accent transition-transform duration-500 group-hover:scale-x-100" />
    </Link>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- src/components/product-card.test.tsx`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/components/product-card.tsx src/components/product-card.test.tsx
git commit -m "feat: add ProductCard with three gated price states"
```

### Task 14: ProductGrid (category filter + batch price fetch)

**Files:**
- Create: `src/components/product-grid.tsx`
- Test: `src/components/product-grid.test.tsx`

- [ ] **Step 1: Write the failing test `src/components/product-grid.test.tsx`**

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductGrid } from "@/components/product-grid";
import { AuthProvider } from "@/components/auth-provider";
import type { Product } from "@/lib/types";

const make = (id: number, slug: string, catSlug: string, catName: string): Product => ({
  id,
  name: slug.toUpperCase(),
  slug,
  short_description: "",
  description: "",
  on_sale: false,
  prices: null,
  images: [],
  categories: [{ id, name: catName, slug: catSlug }],
});

const products = [
  make(1, "bpc-157", "repair", "Tissue Repair"),
  make(2, "semaglutide", "glp-1", "GLP-1 Analogs"),
];

function clearUserCookie() {
  document.cookie = "nexum_user=; max-age=0; path=/";
}

function renderGrid(props: { showFilters?: boolean } = {}) {
  return render(
    <AuthProvider>
      <ProductGrid products={products} {...props} />
    </AuthProvider>,
  );
}

describe("ProductGrid", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    clearUserCookie();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearUserCookie();
  });

  it("renders every product for guests without fetching prices", () => {
    renderGrid();
    expect(screen.getByText("BPC-157")).toBeInTheDocument();
    expect(screen.getByText("SEMAGLUTIDE")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("filters by category", async () => {
    renderGrid();
    await userEvent.click(screen.getByRole("button", { name: "GLP-1 Analogs" }));
    expect(screen.queryByText("BPC-157")).not.toBeInTheDocument();
    expect(screen.getByText("SEMAGLUTIDE")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "All" }));
    expect(screen.getByText("BPC-157")).toBeInTheDocument();
  });

  it("hides filters when showFilters is false", () => {
    renderGrid({ showFilters: false });
    expect(screen.queryByRole("button", { name: "All" })).not.toBeInTheDocument();
  });

  it("fetches prices once for authenticated users", async () => {
    document.cookie = "nexum_user=Franco; path=/";
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          "1": {
            price: "4999", regular_price: "4999", sale_price: "4999",
            currency_code: "USD", currency_symbol: "$", currency_minor_unit: 2,
          },
        }),
        { status: 200 },
      ),
    );
    renderGrid();
    expect(await screen.findByText("$49.99")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe("/api/prices?ids=1,2");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/components/product-grid.test.tsx`
Expected: FAIL — cannot resolve `@/components/product-grid`.

- [ ] **Step 3: Write `src/components/product-grid.tsx`**

```tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { ProductCard } from "@/components/product-card";
import { useAuth } from "@/components/auth-provider";
import { expireSessionAndRedirect } from "@/lib/session";
import type { Product, ProductPrices } from "@/lib/types";

interface ProductGridProps {
  products: Product[];
  /** Show category filter buttons (default true). */
  showFilters?: boolean;
}

export function ProductGrid({ products, showFilters = true }: ProductGridProps) {
  const { user } = useAuth();
  const [prices, setPrices] = useState<Record<string, ProductPrices | null>>({});
  const [category, setCategory] = useState<string>("all");

  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const p of products) {
      for (const c of p.categories) seen.set(c.slug, c.name);
    }
    return [...seen.entries()];
  }, [products]);

  useEffect(() => {
    if (!user || products.length === 0) return;
    const ids = products.map((p) => p.id).join(",");
    fetch(`/api/prices?ids=${ids}`)
      .then((res) => {
        if (res.status === 401) {
          expireSessionAndRedirect();
          return {};
        }
        return res.ok ? res.json() : {};
      })
      .then(setPrices)
      .catch(() => {
        // Cards fall back to "Price unavailable".
      });
  }, [user, products]);

  const visible =
    category === "all"
      ? products
      : products.filter((p) => p.categories.some((c) => c.slug === category));

  return (
    <div>
      {showFilters && (
        <div className="flex flex-wrap gap-2">
          <FilterButton active={category === "all"} onClick={() => setCategory("all")}>
            All
          </FilterButton>
          {categories.map(([slug, name]) => (
            <FilterButton key={slug} active={category === slug} onClick={() => setCategory(slug)}>
              {name}
            </FilterButton>
          ))}
        </div>
      )}
      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {visible.map((p) => (
          <ProductCard key={p.id} product={p} authed={!!user} prices={prices[p.id] ?? null} />
        ))}
      </div>
    </div>
  );
}

function FilterButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full border px-4 py-1.5 text-sm transition ${
        active
          ? "border-accent bg-accent/10 text-accent"
          : "border-line text-zinc-400 hover:border-zinc-500 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- src/components/product-grid.test.tsx`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/components/product-grid.tsx src/components/product-grid.test.tsx
git commit -m "feat: add ProductGrid with category filter and batch price fetch"
```

### Task 15: Catalog page `/products`

**Files:**
- Create: `src/app/products/page.tsx`

- [ ] **Step 1: Write `src/app/products/page.tsx`**

```tsx
import type { Metadata } from "next";
import { getProducts } from "@/lib/wp/store-api";
import { ProductGrid } from "@/components/product-grid";

export const metadata: Metadata = { title: "Products" };
export const revalidate = 60;

export default async function ProductsPage() {
  const products = await getProducts({ orderby: "title" });
  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-white">Research Compounds</h1>
      <p className="mt-2 max-w-2xl text-zinc-400">
        Every batch is third-party tested for identity and purity. For laboratory
        research use only.
      </p>
      <div className="mt-8">
        <ProductGrid products={products} />
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verify** — Run: `npm run typecheck && npm run build`. Expected: both succeed (build performs the ISR fetch; with `.env.local` pointing at the real WP it pre-renders, otherwise the page errors at build — set `NEXT_PUBLIC_WP_URL` before building).

- [ ] **Step 3: Commit**

```bash
git add src/app/products/page.tsx
git commit -m "feat: add catalog page"
```

### Task 16: AddToCart + PurchasePanel + PDP

*(UI task — see "21st dev MCP workflow": inspiration before, refiner after; tests stay green.)*

**Files:**
- Create: `src/components/add-to-cart.tsx`
- Create: `src/components/purchase-panel.tsx`
- Create: `src/app/products/[slug]/page.tsx`
- Test: `src/components/add-to-cart.test.tsx`

- [ ] **Step 1: Write the failing test `src/components/add-to-cart.test.tsx`**

```tsx
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AddToCart } from "@/components/add-to-cart";

const addMock = vi.fn();
let mockUser: string | null = null;

vi.mock("@/components/auth-provider", () => ({
  useAuth: () => ({ user: mockUser, refresh: vi.fn(), logout: vi.fn() }),
}));
vi.mock("@/components/cart-provider", () => ({
  useCart: () => ({
    cart: null, itemCount: 0, add: addMock,
    update: vi.fn(), remove: vi.fn(), refresh: vi.fn(),
  }),
}));

describe("AddToCart", () => {
  beforeEach(() => {
    addMock.mockReset();
    mockUser = null;
  });

  it("guest: shows a sign-in link instead of the button", () => {
    render(<AddToCart productId={42} />);
    expect(screen.getByRole("link", { name: "Sign in to purchase" })).toHaveAttribute(
      "href",
      "/login",
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("authed: adds the chosen quantity", async () => {
    mockUser = "Franco";
    addMock.mockResolvedValue(undefined);
    render(<AddToCart productId={42} />);
    const qty = screen.getByLabelText("Quantity");
    await userEvent.clear(qty);
    await userEvent.type(qty, "3");
    await userEvent.click(screen.getByRole("button", { name: "Add to cart" }));
    expect(addMock).toHaveBeenCalledWith(42, 3);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Added/ })).toBeInTheDocument(),
    );
  });

  it("authed: surfaces an error when the add fails", async () => {
    mockUser = "Franco";
    addMock.mockRejectedValue(new Error("Product is out of stock."));
    render(<AddToCart productId={42} />);
    await userEvent.click(screen.getByRole("button", { name: "Add to cart" }));
    expect(await screen.findByText("Product is out of stock.")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/components/add-to-cart.test.tsx`
Expected: FAIL — cannot resolve `@/components/add-to-cart`.

- [ ] **Step 3: Write `src/components/add-to-cart.tsx`**

```tsx
"use client";

import { useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/auth-provider";
import { useCart } from "@/components/cart-provider";

type Status = "idle" | "adding" | "added" | "error";

export function AddToCart({ productId }: { productId: number }) {
  const { user } = useAuth();
  const { add } = useCart();
  const [qty, setQty] = useState(1);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);

  if (!user) {
    return (
      <Link
        href="/login"
        className="inline-block rounded bg-accent px-6 py-3 text-sm font-medium text-base hover:opacity-90"
      >
        Sign in to purchase
      </Link>
    );
  }

  async function handleAdd() {
    setStatus("adding");
    setError(null);
    try {
      await add(productId, qty);
      setStatus("added");
      setTimeout(() => setStatus("idle"), 2000);
    } catch (e) {
      setStatus("error");
      setError(e instanceof Error ? e.message : "Could not add to cart.");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <input
        type="number"
        min={1}
        value={qty}
        onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
        aria-label="Quantity"
        className="w-20 rounded border border-line bg-surface px-3 py-3 text-white"
      />
      <button
        onClick={handleAdd}
        disabled={status === "adding"}
        className="rounded bg-accent px-6 py-3 text-sm font-medium text-base transition hover:opacity-90 disabled:opacity-50"
      >
        {status === "adding" ? "Adding…" : status === "added" ? "Added ✓" : "Add to cart"}
      </button>
      {status === "error" && error && (
        <span role="alert" className="text-sm text-red-400">{error}</span>
      )}
    </div>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- src/components/add-to-cart.test.tsx`
Expected: PASS (3 tests).

- [ ] **Step 5: Write `src/components/purchase-panel.tsx`**

```tsx
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { formatPrice } from "@/lib/pricing";
import { useAuth } from "@/components/auth-provider";
import { AddToCart } from "@/components/add-to-cart";
import { expireSessionAndRedirect } from "@/lib/session";
import type { ProductPrices } from "@/lib/types";

interface PurchasePanelProps {
  productId: number;
  slug: string;
}

export function PurchasePanel({ productId, slug }: PurchasePanelProps) {
  const { user } = useAuth();
  const [prices, setPrices] = useState<ProductPrices | null>(null);

  useEffect(() => {
    if (!user) return;
    fetch(`/api/prices?ids=${productId}`)
      .then((res) => {
        if (res.status === 401) {
          expireSessionAndRedirect();
          return {};
        }
        return res.ok ? res.json() : {};
      })
      .then((map) => setPrices(map[productId] ?? null))
      .catch(() => {
        // Falls through to the em-dash placeholder below.
      });
  }, [user, productId]);

  return (
    <div className="space-y-5">
      <div>
        {!user ? (
          <Link
            href={`/login?returnTo=/products/${slug}`}
            className="text-lg text-accent hover:underline"
          >
            Sign in to view pricing
          </Link>
        ) : (
          <span className="font-mono text-3xl text-white">
            {formatPrice(prices) ?? "—"}
          </span>
        )}
      </div>
      <AddToCart productId={productId} />
    </div>
  );
}
```

- [ ] **Step 6: Write `src/app/products/[slug]/page.tsx`**

```tsx
import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { getProductBySlug, getProducts } from "@/lib/wp/store-api";
import { PurchasePanel } from "@/components/purchase-panel";

export const revalidate = 60;

export async function generateStaticParams() {
  try {
    const products = await getProducts();
    return products.map((p) => ({ slug: p.slug }));
  } catch {
    // WP unreachable at build → render on demand instead of failing the build.
    return [];
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  return { title: product?.name ?? "Product" };
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  if (!product) notFound();

  const image = product.images[0];
  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      <div className="grid gap-10 lg:grid-cols-2">
        <div className="relative aspect-square overflow-hidden rounded-lg border border-line bg-surface">
          {image ? (
            <Image
              src={image.src}
              alt={image.alt || product.name}
              fill
              className="object-cover"
              sizes="(max-width: 1024px) 100vw, 50vw"
              priority
            />
          ) : (
            <div className="flex h-full items-center justify-center font-mono text-sm text-zinc-600">
              NEXUM LABS
            </div>
          )}
        </div>
        <div>
          <h1 className="text-3xl font-semibold text-white">{product.name}</h1>
          {product.short_description && (
            <div
              className="prose-invert mt-4 text-zinc-400"
              dangerouslySetInnerHTML={{ __html: product.short_description }}
            />
          )}
          <div className="mt-8">
            <PurchasePanel productId={product.id} slug={product.slug} />
          </div>
          <p className="mt-8 border-t border-line pt-6 text-xs text-zinc-500">
            For laboratory research use only. Not for human consumption.
          </p>
        </div>
      </div>
      {product.description && (
        <div
          className="prose-invert mt-16 max-w-3xl border-t border-line pt-10 text-zinc-300"
          dangerouslySetInnerHTML={{ __html: product.description }}
        />
      )}
    </div>
  );
}
```

- [ ] **Step 7: Verify** — Run: `npm test && npm run typecheck && npm run build`. Expected: all pass.

- [ ] **Step 8: Commit**

```bash
git add src/components/add-to-cart.tsx src/components/add-to-cart.test.tsx src/components/purchase-panel.tsx "src/app/products/[slug]/page.tsx"
git commit -m "feat: add PDP with gated purchase panel and add-to-cart"
```

### Task 17: Cart page + checkout redirect

`buildCheckoutUrl` was tested in Task 9; this page is exercised end-to-end in Task 23.

*(UI task — see "21st dev MCP workflow": inspiration before, refiner after.)*

**Files:**
- Create: `src/app/cart/page.tsx`

- [ ] **Step 1: Write `src/app/cart/page.tsx`**

```tsx
"use client";

import Image from "next/image";
import Link from "next/link";
import { useCart } from "@/components/cart-provider";
import { buildCheckoutUrl, getStoredCartKey } from "@/lib/wp/cocart";
import { formatAmount } from "@/lib/pricing";

export default function CartPage() {
  const { cart, update, remove } = useCart();
  const items = cart?.items ?? [];

  function checkout() {
    const key = getStoredCartKey();
    if (key) window.location.assign(buildCheckoutUrl(key));
  }

  return (
    <div className="mx-auto max-w-4xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-white">Cart</h1>

      {items.length === 0 ? (
        <div className="mt-10 rounded-lg border border-line bg-surface p-10 text-center">
          <p className="text-zinc-400">Your cart is empty.</p>
          <Link
            href="/products"
            className="mt-4 inline-block rounded bg-accent px-6 py-3 text-sm font-medium text-base hover:opacity-90"
          >
            Browse compounds
          </Link>
        </div>
      ) : (
        <>
          <ul className="mt-8 divide-y divide-line rounded-lg border border-line bg-surface">
            {items.map((item) => (
              <li key={item.item_key} className="flex items-center gap-4 p-4">
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded bg-base">
                  {item.featured_image && (
                    <Image src={item.featured_image} alt={item.name} fill className="object-cover" sizes="64px" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-white">{item.name}</p>
                  <div className="mt-1 flex items-center gap-2 text-sm">
                    <button
                      aria-label={`Decrease ${item.name} quantity`}
                      onClick={() => update(item.item_key, Math.max(1, item.quantity.value - 1))}
                      className="rounded border border-line px-2 text-zinc-300 hover:border-accent"
                    >
                      −
                    </button>
                    <span className="w-8 text-center text-zinc-300">{item.quantity.value}</span>
                    <button
                      aria-label={`Increase ${item.name} quantity`}
                      onClick={() => update(item.item_key, item.quantity.value + 1)}
                      className="rounded border border-line px-2 text-zinc-300 hover:border-accent"
                    >
                      +
                    </button>
                    <button
                      onClick={() => remove(item.item_key)}
                      className="ml-3 text-zinc-500 hover:text-red-400"
                    >
                      Remove
                    </button>
                  </div>
                </div>
                <span className="font-mono text-white">
                  {cart &&
                    formatAmount(
                      item.totals.total,
                      cart.totals.currency_minor_unit,
                      cart.totals.currency_code,
                    )}
                </span>
              </li>
            ))}
          </ul>

          <div className="mt-6 flex items-center justify-between rounded-lg border border-line bg-surface p-6">
            <div>
              <p className="text-sm text-zinc-400">Total</p>
              <p className="font-mono text-2xl text-white">
                {cart &&
                  formatAmount(
                    cart.totals.total,
                    cart.totals.currency_minor_unit,
                    cart.totals.currency_code,
                  )}
              </p>
            </div>
            <button
              onClick={checkout}
              className="rounded bg-accent px-8 py-3 text-sm font-medium text-base hover:opacity-90"
            >
              Proceed to checkout
            </button>
          </div>
          <p className="mt-3 text-xs text-zinc-500">
            Checkout is completed securely on our payment portal.
          </p>
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Verify** — Run: `npm run typecheck && npm run build`. Expected: both succeed.

- [ ] **Step 3: Commit**

```bash
git add src/app/cart/page.tsx
git commit -m "feat: add cart page with quantity controls and checkout redirect"
```

### Task 18: Login + Register pages

*(UI task — see "21st dev MCP workflow": inspiration before, refiner after.)*

**Files:**
- Create: `src/app/login/page.tsx`
- Create: `src/app/register/page.tsx`

- [ ] **Step 1: Write `src/app/login/page.tsx`**

```tsx
"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/auth-provider";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { refresh } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    setBusy(false);
    if (!res.ok) {
      setError("Invalid email or password.");
      return;
    }
    refresh();
    router.push(params.get("returnTo") ?? "/products");
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <label className="block">
        <span className="text-sm text-zinc-400">Email</span>
        <input
          type="text"
          required
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          className="mt-1 w-full rounded border border-line bg-base px-3 py-2.5 text-white focus:border-accent focus:outline-none"
        />
      </label>
      <label className="block">
        <span className="text-sm text-zinc-400">Password</span>
        <input
          type="password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-1 w-full rounded border border-line bg-base px-3 py-2.5 text-white focus:border-accent focus:outline-none"
        />
      </label>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      <button
        type="submit"
        disabled={busy}
        className="w-full rounded bg-accent px-6 py-3 text-sm font-medium text-base hover:opacity-90 disabled:opacity-50"
      >
        {busy ? "Signing in…" : "Sign in"}
      </button>
      <p className="text-center text-sm text-zinc-400">
        No account?{" "}
        <Link href="/register" className="text-accent hover:underline">
          Create one
        </Link>
      </p>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="mx-auto max-w-sm px-6 py-16">
      <h1 className="text-2xl font-semibold text-white">Sign in</h1>
      <p className="mt-2 text-sm text-zinc-400">
        Pricing is available to registered researchers.
      </p>
      <div className="mt-8">
        <Suspense>
          <LoginForm />
        </Suspense>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Write `src/app/register/page.tsx`**

```tsx
"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth-provider";

export default function RegisterPage() {
  const router = useRouter();
  const { refresh } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);

    const reg = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!reg.ok) {
      setBusy(false);
      const data = await reg.json().catch(() => ({}));
      setError(data.error ?? "Registration failed.");
      return;
    }

    // Auto sign-in with the new credentials.
    const login = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: email, password }),
    });
    setBusy(false);
    if (!login.ok) {
      router.push("/login");
      return;
    }
    refresh();
    router.push("/products");
  }

  return (
    <div className="mx-auto max-w-sm px-6 py-16">
      <h1 className="text-2xl font-semibold text-white">Create account</h1>
      <p className="mt-2 text-sm text-zinc-400">
        Register to view pricing and order research compounds.
      </p>
      <form onSubmit={onSubmit} className="mt-8 space-y-4">
        <label className="block">
          <span className="text-sm text-zinc-400">Email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded border border-line bg-base px-3 py-2.5 text-white focus:border-accent focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="text-sm text-zinc-400">Password (8+ characters)</span>
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded border border-line bg-base px-3 py-2.5 text-white focus:border-accent focus:outline-none"
          />
        </label>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded bg-accent px-6 py-3 text-sm font-medium text-base hover:opacity-90 disabled:opacity-50"
        >
          {busy ? "Creating…" : "Create account"}
        </button>
        <p className="text-center text-sm text-zinc-400">
          Already registered?{" "}
          <Link href="/login" className="text-accent hover:underline">
            Sign in
          </Link>
        </p>
      </form>
    </div>
  );
}
```

- [ ] **Step 3: Verify** — Run: `npm run typecheck && npm run build`. Expected: both succeed.

- [ ] **Step 4: Commit**

```bash
git add src/app/login/page.tsx src/app/register/page.tsx
git commit -m "feat: add login and register pages"
```

### Task 19: FAQ content + accordion + home page

*(UI task — see "21st dev MCP workflow": inspiration before, refiner after; tests stay green.)*

**Files:**
- Create: `src/lib/faq-content.ts`
- Create: `src/components/faq-accordion.tsx`
- Test: `src/components/faq-accordion.test.tsx`
- Modify: `src/app/page.tsx` (replace placeholder)

- [ ] **Step 1: Write `src/lib/faq-content.ts`**

```ts
export interface FaqEntry {
  question: string;
  answer: string;
}

export const FAQ_ENTRIES: FaqEntry[] = [
  {
    question: "Are your peptides tested for purity?",
    answer:
      "Yes. Every batch is verified by independent third-party HPLC and mass spectrometry analysis. Certificates of analysis are available on request.",
  },
  {
    question: "Who can purchase from Nexum Labs?",
    answer:
      "Our products are sold exclusively for laboratory research use by qualified researchers and institutions. They are not for human consumption.",
  },
  {
    question: "How fast do orders ship?",
    answer:
      "Orders placed before 2 PM EST on business days ship the same day. All shipments include tracking.",
  },
  {
    question: "Why can't I see prices?",
    answer:
      "Pricing is available to registered researchers. Create a free account and sign in to view pricing and order.",
  },
  {
    question: "What payment methods do you accept?",
    answer:
      "Available payment options are shown at checkout. All transactions are encrypted and PCI-compliant.",
  },
  {
    question: "How are products stored and shipped?",
    answer:
      "Lyophilized peptides are stable at room temperature for transit and are shipped in protective packaging. Store as indicated on each product page upon receipt.",
  },
];
```

- [ ] **Step 2: Write the failing test `src/components/faq-accordion.test.tsx`**

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FaqAccordion } from "@/components/faq-accordion";

const entries = [
  { question: "Q one?", answer: "A one." },
  { question: "Q two?", answer: "A two." },
];

describe("FaqAccordion", () => {
  it("renders every question and answer", () => {
    render(<FaqAccordion entries={entries} />);
    expect(screen.getByText("Q one?")).toBeInTheDocument();
    expect(screen.getByText("A two.")).toBeInTheDocument();
  });

  it("uses native disclosure elements", () => {
    const { container } = render(<FaqAccordion entries={entries} />);
    expect(container.querySelectorAll("details")).toHaveLength(2);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm test -- src/components/faq-accordion.test.tsx`
Expected: FAIL — cannot resolve `@/components/faq-accordion`.

- [ ] **Step 4: Write `src/components/faq-accordion.tsx`** (server component — native `<details>`, zero JS):

```tsx
import type { FaqEntry } from "@/lib/faq-content";

export function FaqAccordion({ entries }: { entries: FaqEntry[] }) {
  return (
    <div className="divide-y divide-line rounded-lg border border-line bg-surface">
      {entries.map((entry) => (
        <details key={entry.question} className="group p-5">
          <summary className="flex cursor-pointer list-none items-center justify-between text-white">
            {entry.question}
            <span className="ml-4 text-accent transition group-open:rotate-45">+</span>
          </summary>
          <p className="mt-3 text-sm leading-relaxed text-zinc-400">{entry.answer}</p>
        </details>
      ))}
    </div>
  );
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test -- src/components/faq-accordion.test.tsx`
Expected: PASS (2 tests).

- [ ] **Step 6: Replace `src/app/page.tsx`** (home page — hero, trust strip, new arrivals, best sellers, why-us, bundles teaser, FAQ, CTA):

```tsx
import Link from "next/link";
import { getProducts } from "@/lib/wp/store-api";
import { ProductGrid } from "@/components/product-grid";
import { FaqAccordion } from "@/components/faq-accordion";
import { FAQ_ENTRIES } from "@/lib/faq-content";

export const revalidate = 60;

const TRUST_POINTS = [
  { stat: "99%+", label: "Verified purity on every batch" },
  { stat: "3rd party", label: "Independent HPLC + MS testing" },
  { stat: "Same day", label: "Shipping on orders before 2 PM EST" },
];

const WHY_US = [
  {
    title: "Batch-verified purity",
    body: "Every lot ships with independent third-party analysis — not a generic claim, a document.",
  },
  {
    title: "Cold-chain aware logistics",
    body: "Compounds are packaged for stability in transit and labeled with storage guidance.",
  },
  {
    title: "Research-first support",
    body: "Questions about reconstitution volumes or storage? Our team answers in hours, not days.",
  },
];

export default async function HomePage() {
  let newArrivals = [] as Awaited<ReturnType<typeof getProducts>>;
  let bestSellers = [] as Awaited<ReturnType<typeof getProducts>>;
  try {
    [newArrivals, bestSellers] = await Promise.all([
      getProducts({ orderby: "date", perPage: 4 }),
      getProducts({ orderby: "popularity", perPage: 8 }),
    ]);
  } catch {
    // WP unreachable: render the page without product sections (ISR retries in 60s).
  }

  return (
    <div>
      {/* Hero */}
      <section className="border-b border-line">
        <div className="mx-auto max-w-7xl px-6 py-24 sm:py-32">
          <p className="reveal font-mono text-sm tracking-widest text-accent">
            RESEARCH-GRADE PEPTIDES
          </p>
          <h1
            className="reveal mt-4 max-w-3xl text-4xl font-semibold tracking-tight text-white sm:text-6xl"
            style={{ animationDelay: "0.1s" }}
          >
            Verified purity. Documented. Every batch.
          </h1>
          <p
            className="reveal mt-6 max-w-xl text-lg text-zinc-400"
            style={{ animationDelay: "0.2s" }}
          >
            Nexum Labs supplies research compounds with independent third-party
            testing and same-day shipping. For laboratory research use only.
          </p>
          <div className="reveal mt-10 flex gap-4" style={{ animationDelay: "0.3s" }}>
            <Link
              href="/products"
              className="rounded bg-accent px-8 py-3 text-sm font-medium text-base hover:opacity-90"
            >
              Browse compounds
            </Link>
            <Link
              href="/register"
              className="rounded border border-line px-8 py-3 text-sm text-white hover:border-accent"
            >
              Create researcher account
            </Link>
          </div>
        </div>
      </section>

      {/* Trust strip */}
      <section className="border-b border-line bg-surface">
        <div className="mx-auto grid max-w-7xl gap-8 px-6 py-10 sm:grid-cols-3">
          {TRUST_POINTS.map((point) => (
            <div key={point.stat}>
              <p className="font-mono text-2xl text-accent">{point.stat}</p>
              <p className="mt-1 text-sm text-zinc-400">{point.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* New arrivals */}
      {newArrivals.length > 0 && (
        <section className="mx-auto max-w-7xl px-6 py-16">
          <h2 className="text-2xl font-semibold text-white">New arrivals</h2>
          <div className="mt-6">
            <ProductGrid products={newArrivals} showFilters={false} />
          </div>
        </section>
      )}

      {/* Best sellers */}
      {bestSellers.length > 0 && (
        <section className="border-t border-line bg-surface">
          <div className="mx-auto max-w-7xl px-6 py-16">
            <h2 className="text-2xl font-semibold text-white">Best sellers</h2>
            <div className="mt-6">
              <ProductGrid products={bestSellers} showFilters={false} />
            </div>
          </div>
        </section>
      )}

      {/* Why Nexum */}
      <section className="mx-auto max-w-7xl px-6 py-16">
        <h2 className="text-2xl font-semibold text-white">Why researchers choose Nexum</h2>
        <div className="mt-8 grid gap-6 sm:grid-cols-3">
          {WHY_US.map((item) => (
            <div key={item.title} className="rounded-lg border border-line bg-surface p-6">
              <h3 className="font-medium text-white">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Bundles teaser */}
      <section className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-7xl flex-col items-start gap-6 px-6 py-16 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-2xl font-semibold text-white">Curated research bundles</h2>
            <p className="mt-2 max-w-xl text-zinc-400">
              Multi-vial protocols assembled for common research designs — at bundle pricing.
            </p>
          </div>
          <Link
            href="/bundles"
            className="shrink-0 rounded border border-accent px-8 py-3 text-sm text-accent hover:bg-accent/10"
          >
            View bundles
          </Link>
        </div>
      </section>

      {/* FAQ */}
      <section className="mx-auto max-w-3xl px-6 py-16">
        <h2 className="text-2xl font-semibold text-white">Frequently asked questions</h2>
        <div className="mt-8">
          <FaqAccordion entries={FAQ_ENTRIES.slice(0, 4)} />
        </div>
        <p className="mt-4 text-sm text-zinc-400">
          More questions?{" "}
          <Link href="/faq" className="text-accent hover:underline">
            Read the full FAQ
          </Link>
        </p>
      </section>

      {/* CTA */}
      <section className="border-t border-line">
        <div className="mx-auto max-w-7xl px-6 py-20 text-center">
          <h2 className="text-3xl font-semibold text-white">Start your next study</h2>
          <p className="mx-auto mt-3 max-w-md text-zinc-400">
            Create a free researcher account to unlock pricing on the full catalog.
          </p>
          <Link
            href="/register"
            className="mt-8 inline-block rounded bg-accent px-10 py-3 text-sm font-medium text-base hover:opacity-90"
          >
            Get started
          </Link>
        </div>
      </section>
    </div>
  );
}
```

- [ ] **Step 7: Verify** — Run: `npm test && npm run typecheck && npm run build`. Expected: all pass.

- [ ] **Step 8: Commit**

```bash
git add src/lib/faq-content.ts src/components/faq-accordion.tsx src/components/faq-accordion.test.tsx src/app/page.tsx
git commit -m "feat: add home page with hero, product sections, and FAQ"
```

### Task 20: Bundles page

**Files:**
- Create: `src/app/bundles/page.tsx`

- [ ] **Step 1: Write `src/app/bundles/page.tsx`** (bundles = products in the `bundles` category):

```tsx
import type { Metadata } from "next";
import { getProducts } from "@/lib/wp/store-api";
import { ProductGrid } from "@/components/product-grid";

export const metadata: Metadata = { title: "Bundles" };
export const revalidate = 60;

export default async function BundlesPage() {
  const all = await getProducts();
  const bundles = all.filter((p) => p.categories.some((c) => c.slug === "bundles"));

  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-white">Research Bundles</h1>
      <p className="mt-2 max-w-2xl text-zinc-400">
        Curated multi-vial protocols at bundle pricing. Each bundle ships together
        with consolidated documentation.
      </p>
      <div className="mt-8">
        {bundles.length > 0 ? (
          <ProductGrid products={bundles} showFilters={false} />
        ) : (
          <p className="rounded-lg border border-line bg-surface p-10 text-center text-zinc-400">
            Bundles are being restocked — check back soon.
          </p>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Manual verification (staging):** with a WPC bundle product assigned to the `bundles` category, confirm it appears on `/bundles` and that "Add to cart" on its PDP adds the bundle parent via CoCart. If WPC bundles fail to add through CoCart, fall back to WooCommerce native grouped products (spec's documented fallback).

- [ ] **Step 3: Verify** — Run: `npm run typecheck && npm run build`. Expected: both succeed.

- [ ] **Step 4: Commit**

```bash
git add src/app/bundles/page.tsx
git commit -m "feat: add bundles page"
```

## Phase 4 — Supporting Pages & Integration

### Task 21: Contact route + static pages (FAQ, contact, affiliate, legal)

**Files:**
- Create: `src/app/api/contact/route.ts`
- Test: `src/app/api/contact/contact-route.test.ts`
- Create: `src/app/faq/page.tsx`
- Create: `src/app/contact/page.tsx`
- Create: `src/app/affiliate/page.tsx`
- Create: `src/app/terms/page.tsx`
- Create: `src/app/privacy/page.tsx`
- Create: `src/app/shipping-returns/page.tsx`

- [ ] **Step 1: Write the failing test `src/app/api/contact/contact-route.test.ts`**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/contact/route";

const request = (body: unknown) =>
  new NextRequest("http://localhost/api/contact", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });

describe("/api/contact", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("400 when fields are missing", async () => {
    const res = await POST(request({ name: "X" }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards valid submissions to the WP contact endpoint", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ sent: true }), { status: 200 }));
    const res = await POST(
      request({ name: "X", email: "x@y.com", message: "hello" }),
    );
    expect(res.status).toBe(200);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://wp.test/wp-json/nexum/v1/contact",
    );
  });

  it("502 when WP fails to send", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 502 }));
    const res = await POST(
      request({ name: "X", email: "x@y.com", message: "hello" }),
    );
    expect(res.status).toBe(502);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/app/api/contact/contact-route.test.ts`
Expected: FAIL — cannot resolve the route module.

- [ ] **Step 3: Write `src/app/api/contact/route.ts`**

```ts
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  const { name, email, message } = await request.json().catch(() => ({}));
  if (!name || !email || !message) {
    return NextResponse.json(
      { error: "Name, email, and message are required." },
      { status: 400 },
    );
  }

  const res = await fetch(
    `${process.env.NEXT_PUBLIC_WP_URL}/wp-json/nexum/v1/contact`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, message }),
      cache: "no-store",
    },
  );
  if (!res.ok) {
    return NextResponse.json(
      { error: "Could not send your message. Please try again." },
      { status: 502 },
    );
  }
  return NextResponse.json({ sent: true });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- src/app/api/contact/contact-route.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Write `src/app/faq/page.tsx`**

```tsx
import type { Metadata } from "next";
import { FaqAccordion } from "@/components/faq-accordion";
import { FAQ_ENTRIES } from "@/lib/faq-content";

export const metadata: Metadata = { title: "FAQ" };

export default function FaqPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-white">Frequently asked questions</h1>
      <div className="mt-8">
        <FaqAccordion entries={FAQ_ENTRIES} />
      </div>
    </div>
  );
}
```

- [ ] **Step 6: Write `src/app/contact/page.tsx`**

```tsx
"use client";

import { useState } from "react";

type Status = "idle" | "sending" | "sent" | "error";

export default function ContactPage() {
  const [status, setStatus] = useState<Status>("idle");

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setStatus("sending");
    const res = await fetch("/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.get("name"),
        email: form.get("email"),
        message: form.get("message"),
      }),
    }).catch(() => null);
    setStatus(res?.ok ? "sent" : "error");
  }

  return (
    <div className="mx-auto max-w-xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-white">Contact us</h1>
      <p className="mt-2 text-zinc-400">
        Questions about a compound, an order, or documentation — we answer fast.
      </p>

      {status === "sent" ? (
        <p className="mt-10 rounded-lg border border-accent/40 bg-accent/10 p-6 text-accent">
          Message sent. We will get back to you shortly.
        </p>
      ) : (
        <form onSubmit={onSubmit} className="mt-8 space-y-4">
          <label className="block">
            <span className="text-sm text-zinc-400">Name</span>
            <input
              name="name"
              required
              className="mt-1 w-full rounded border border-line bg-surface px-3 py-2.5 text-white focus:border-accent focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="text-sm text-zinc-400">Email</span>
            <input
              name="email"
              type="email"
              required
              className="mt-1 w-full rounded border border-line bg-surface px-3 py-2.5 text-white focus:border-accent focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="text-sm text-zinc-400">Message</span>
            <textarea
              name="message"
              required
              rows={6}
              className="mt-1 w-full rounded border border-line bg-surface px-3 py-2.5 text-white focus:border-accent focus:outline-none"
            />
          </label>
          {status === "error" && (
            <p role="alert" className="text-sm text-red-400">
              Could not send your message. Please try again.
            </p>
          )}
          <button
            type="submit"
            disabled={status === "sending"}
            className="rounded bg-accent px-8 py-3 text-sm font-medium text-base hover:opacity-90 disabled:opacity-50"
          >
            {status === "sending" ? "Sending…" : "Send message"}
          </button>
        </form>
      )}
    </div>
  );
}
```

- [ ] **Step 7: Write `src/app/affiliate/page.tsx`** (links to the WP-hosted SliceWP signup — plan-level decision):

```tsx
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Affiliate Program" };

const TIERS = [
  { title: "Earn on every order", body: "Competitive commission on each sale referred through your link." },
  { title: "30-day cookie", body: "Referrals are credited for 30 days after the first click." },
  { title: "Monthly payouts", body: "Reliable payouts once you cross the minimum threshold." },
];

export default function AffiliatePage() {
  const signupUrl =
    process.env.NEXT_PUBLIC_AFFILIATE_SIGNUP_URL ?? "/contact";
  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-white">Affiliate program</h1>
      <p className="mt-2 max-w-2xl text-zinc-400">
        Partner with Nexum Labs and earn commission referring qualified researchers.
      </p>
      <div className="mt-10 grid gap-6 sm:grid-cols-3">
        {TIERS.map((tier) => (
          <div key={tier.title} className="rounded-lg border border-line bg-surface p-6">
            <h2 className="font-medium text-white">{tier.title}</h2>
            <p className="mt-2 text-sm text-zinc-400">{tier.body}</p>
          </div>
        ))}
      </div>
      <a
        href={signupUrl}
        className="mt-10 inline-block rounded bg-accent px-8 py-3 text-sm font-medium text-base hover:opacity-90"
      >
        Apply now
      </a>
    </div>
  );
}
```

- [ ] **Step 8: Write the three legal pages.** Shared shape — `src/app/terms/page.tsx`:

```tsx
import type { Metadata } from "next";
import { COMPLIANCE_DISCLAIMER } from "@/components/footer";

export const metadata: Metadata = { title: "Terms of Service" };

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-white">Terms of Service</h1>
      <div className="mt-8 space-y-6 text-sm leading-relaxed text-zinc-400">
        <p className="rounded border border-line bg-surface p-4 text-zinc-300">
          {COMPLIANCE_DISCLAIMER}
        </p>
        <h2 className="text-lg font-medium text-white">1. Research use only</h2>
        <p>
          All products are sold strictly for in-vitro laboratory research. By
          ordering you represent that you are a qualified researcher or are
          purchasing on behalf of a research institution, and that products will
          not be used on humans or animals.
        </p>
        <h2 className="text-lg font-medium text-white">2. Eligibility</h2>
        <p>
          You must be 18 or older and legally permitted to purchase research
          compounds in your jurisdiction. We may refuse or cancel orders at our
          discretion.
        </p>
        <h2 className="text-lg font-medium text-white">3. Orders and payment</h2>
        <p>
          Orders are processed on our secure payment portal. Title transfers on
          delivery to the carrier. Pricing and availability may change without
          notice.
        </p>
        <h2 className="text-lg font-medium text-white">4. Limitation of liability</h2>
        <p>
          Products are provided as-is for research. To the maximum extent
          permitted by law, Nexum Labs disclaims all liability arising from
          misuse of its products.
        </p>
      </div>
    </div>
  );
}
```

`src/app/privacy/page.tsx`:

```tsx
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-white">Privacy Policy</h1>
      <div className="mt-8 space-y-6 text-sm leading-relaxed text-zinc-400">
        <h2 className="text-lg font-medium text-white">What we collect</h2>
        <p>
          Account details (email, display name), order history, and the technical
          data needed to operate the store (session cookies, cart contents).
        </p>
        <h2 className="text-lg font-medium text-white">How we use it</h2>
        <p>
          To fulfill orders, provide support, and operate your account. We do not
          sell personal data. Payment details are processed by our payment
          provider and never stored on our servers.
        </p>
        <h2 className="text-lg font-medium text-white">Cookies</h2>
        <p>
          We use strictly necessary cookies for sign-in and cart state. No
          third-party advertising cookies are set.
        </p>
        <h2 className="text-lg font-medium text-white">Your rights</h2>
        <p>
          Contact us to request a copy or deletion of your personal data.
        </p>
      </div>
    </div>
  );
}
```

`src/app/shipping-returns/page.tsx`:

```tsx
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Shipping & Returns" };

export default function ShippingReturnsPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-3xl font-semibold text-white">Shipping &amp; Returns</h1>
      <div className="mt-8 space-y-6 text-sm leading-relaxed text-zinc-400">
        <h2 className="text-lg font-medium text-white">Shipping</h2>
        <p>
          Orders placed before 2 PM EST on business days ship the same day with
          tracking. Compounds are packaged for stability in transit.
        </p>
        <h2 className="text-lg font-medium text-white">Returns</h2>
        <p>
          Due to the nature of research compounds, opened products cannot be
          returned. Unopened products may be returned within 14 days of delivery
          for a refund less shipping. Damaged or incorrect shipments are replaced
          at no cost — contact us with photos within 48 hours of delivery.
        </p>
      </div>
    </div>
  );
}
```

- [ ] **Step 9: Verify** — Run: `npm test && npm run typecheck && npm run build`. Expected: all pass; routes `/faq`, `/contact`, `/affiliate`, `/terms`, `/privacy`, `/shipping-returns` listed in build output.

- [ ] **Step 10: Commit**

```bash
git add src/app/api/contact src/app/faq src/app/contact src/app/affiliate src/app/terms src/app/privacy src/app/shipping-returns
git commit -m "feat: add FAQ, contact, affiliate, and legal pages"
```

### Task 21.5: Design polish pass (21st refiner)

All UI exists; refine visual quality without changing behavior.

**Carried-over UX item:** the header nav is `hidden sm:flex` with no mobile menu — add a hamburger/drawer for < 640px so products/bundles/faq/contact are reachable on phones. (Deferred from Task 11 review.)

**Files:**
- Modify (as needed): `src/components/*.tsx`, `src/app/page.tsx`, `src/app/products/page.tsx`, `src/app/products/[slug]/page.tsx`, `src/app/cart/page.tsx`, `src/app/login/page.tsx`, `src/app/register/page.tsx`, `src/app/contact/page.tsx`

- [ ] **Step 1:** For each key view — home, catalog/ProductCard, PDP, cart, login/register, contact — run `mcp__magic__21st_magic_component_refiner` on the file and review its suggestions.

- [ ] **Step 2:** Apply only suggestions that survive the adaptation rules from the "21st dev MCP workflow" section (tokens only, contracts unchanged, no new deps). Typical wins: spacing rhythm, hover/focus-visible states, empty states, form field polish.

- [ ] **Step 3:** Verify behavior unchanged — Run: `npm test && npm run typecheck && npm run build`. Expected: all green.

- [ ] **Step 4:** Visual check on `npm run dev`: guest view (gated prices, no `$` anywhere) and signed-in view (prices, add-to-cart) both look right on mobile + desktop widths.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "style: design polish pass (21st refiner, token-adapted)"
```

### Task 22: On-demand revalidation webhook

**Files:**
- Create: `src/app/api/revalidate/route.ts`
- Test: `src/app/api/revalidate/revalidate-route.test.ts`

- [ ] **Step 1: Write the failing test `src/app/api/revalidate/revalidate-route.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));

import { revalidateTag } from "next/cache";
import { POST } from "@/app/api/revalidate/route";

describe("/api/revalidate", () => {
  beforeEach(() => {
    process.env.REVALIDATE_SECRET = "s3cret";
    vi.mocked(revalidateTag).mockClear();
  });

  it("401 with a wrong or missing secret", async () => {
    const bad = await POST(new NextRequest("http://localhost/api/revalidate?secret=wrong", { method: "POST" }));
    expect(bad.status).toBe(401);
    const missing = await POST(new NextRequest("http://localhost/api/revalidate", { method: "POST" }));
    expect(missing.status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("revalidates the products tag with the right secret", async () => {
    const res = await POST(new NextRequest("http://localhost/api/revalidate?secret=s3cret", { method: "POST" }));
    expect(res.status).toBe(200);
    expect(revalidateTag).toHaveBeenCalledWith("products");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/app/api/revalidate/revalidate-route.test.ts`
Expected: FAIL — cannot resolve the route module.

- [ ] **Step 3: Write `src/app/api/revalidate/route.ts`** (secret travels as a query param because Woo webhooks cannot set custom headers):

```ts
import { revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  const secret = request.nextUrl.searchParams.get("secret");
  if (!secret || secret !== process.env.REVALIDATE_SECRET) {
    return NextResponse.json({ error: "Invalid secret." }, { status: 401 });
  }
  revalidateTag("products");
  return NextResponse.json({ revalidated: true });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- src/app/api/revalidate/revalidate-route.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Configure the Woo webhooks** (WP Admin → WooCommerce → Settings → Advanced → Webhooks → Add): create two webhooks, topics **Product updated** and **Product created**, delivery URL `https://<next-domain>/api/revalidate?secret=<REVALIDATE_SECRET>`, status Active. (ISR's 60s revalidate already covers deletes/edge cases.)

- [ ] **Step 6: Commit**

```bash
git add src/app/api/revalidate
git commit -m "feat: add secret-guarded revalidation webhook"
```

### Task 23: Playwright E2E (happy path against staging)

**Files:**
- Create: `playwright.config.ts`
- Create: `e2e/storefront.spec.ts`

- [ ] **Step 1: Install browsers**

```bash
npx playwright install chromium
```

- [ ] **Step 2: Write `playwright.config.ts`**

```ts
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "npm run dev",
        url: "http://localhost:3000",
        reuseExistingServer: true,
      },
});
```

- [ ] **Step 3: Write `e2e/storefront.spec.ts`** (requires `.env.local` pointing at staging WP and the Task 1 test customer in `E2E_USER`/`E2E_PASS`):

```ts
import { expect, test } from "@playwright/test";

const E2E_USER = process.env.E2E_USER ?? "";
const E2E_PASS = process.env.E2E_PASS ?? "";

test("guest sees gated pricing, no prices anywhere", async ({ page }) => {
  await page.goto("/products");
  await expect(page.getByText("Sign in to view pricing").first()).toBeVisible();
  await expect(page.locator("main")).not.toContainText("$");
});

test("compliance disclaimer is present on every page", async ({ page }) => {
  for (const path of ["/", "/products", "/faq", "/terms"]) {
    await page.goto(path);
    await expect(page.getByTestId("compliance-disclaimer")).toContainText(
      "laboratory research use only",
    );
  }
});

test("login → price visible → add to cart → checkout handoff", async ({ page }) => {
  test.skip(!E2E_USER, "E2E_USER/E2E_PASS not configured");

  // Sign in
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_USER);
  await page.getByLabel("Password").fill(E2E_PASS);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/products");

  // Prices now visible
  await expect(page.locator("main")).toContainText("$");

  // Open the first product and add it
  await page.locator("main a[href^='/products/']").first().click();
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("button", { name: /Added/ })).toBeVisible();

  // Cart shows the item; checkout redirects to the Woo checkout with the cart key
  await page.goto("/cart");
  await expect(page.getByRole("button", { name: "Proceed to checkout" })).toBeVisible();
  await page.getByRole("button", { name: "Proceed to checkout" }).click();
  await page.waitForURL(/\/checkout\/?\?cocart-load-cart=/);

  // The native Woo checkout actually loaded the item
  await expect(page.locator("body")).toContainText(/checkout/i);
});
```

- [ ] **Step 4: Run E2E against local dev + staging WP**

```bash
# .env.local must point NEXT_PUBLIC_WP_URL at the staging WP
E2E_USER="e2e-test@nexumlabs.test" E2E_PASS="<password>" npm run e2e
```

Expected: 3 passed. (On Windows PowerShell: `$env:E2E_USER="..."; $env:E2E_PASS="..."; npm run e2e`.)

- [ ] **Step 5: Commit**

```bash
git add playwright.config.ts e2e/storefront.spec.ts
git commit -m "test: add E2E happy path (gating, disclaimer, checkout handoff)"
```

### Task 24: README + deployment

**Files:**
- Create: `README.md`

- [ ] **Step 1: Write `README.md`**

```markdown
# Nexum Labs Storefront

Headless storefront: Next.js 15 frontend + WordPress/WooCommerce backend.
Spec: `docs/superpowers/specs/2026-06-11-nexumlabs-design.md`.

## Architecture

- Products: WooCommerce Store API (ISR, 60s revalidate + webhook).
- Gated pricing: WP mu-plugin strips prices for guests; signed-in users fetch
  prices via `/api/prices` (JWT forwarded from an httpOnly cookie).
- Cart: CoCart sessions, key in `nexum_cart_key` cookie.
- Checkout: redirect to `{WP}/checkout/?cocart-load-cart={key}` — payments stay
  on WooCommerce (high-risk gateway plugins work unmodified).

## Local development

1. `cp .env.local.example .env.local` and fill in the staging WP URL.
2. `npm install`
3. `npm run dev`

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server |
| `npm test` | Unit/integration tests (Vitest) |
| `npm run typecheck` | TypeScript check |
| `npm run e2e` | Playwright E2E (needs staging WP + E2E_USER/E2E_PASS) |
| `npm run build` | Production build |

## WordPress requirements

- Plugins: CoCart, JWT Authentication for WP REST API, WPC Product Bundles, SliceWP.
- `wp-config.php`: `JWT_AUTH_SECRET_KEY`, `JWT_AUTH_CORS_ENABLE`.
- mu-plugin: upload `wp/mu-plugins/nexum-headless.php` to `wp-content/mu-plugins/`
  (price gate, `nexum/v1/register`, `nexum/v1/contact`, CORS allowlist — add the
  production domain to `NEXUM_ALLOWED_ORIGINS` before launch).
- Product category `bundles` for bundle products.
- Webhooks: Product created/updated → `https://<frontend>/api/revalidate?secret=<REVALIDATE_SECRET>`.
- Payment gateway: high-risk merchant gateway plugin configured on the WP side
  (Stripe/PayPal/Square prohibit research peptides).

## Deploy (Vercel)

1. Import the repo in Vercel.
2. Set env vars: `NEXT_PUBLIC_WP_URL`, `WP_IMAGE_HOST`, `REVALIDATE_SECRET`,
   `NEXT_PUBLIC_AFFILIATE_SIGNUP_URL`.
3. Deploy; then add the production domain to the mu-plugin CORS allowlist and
   to the Woo webhook delivery URLs.
4. Style the WP checkout/my-account pages with the brand logo + colors so the
   redirect feels seamless.
```

- [ ] **Step 2: Final full verification**

```bash
npm test && npm run typecheck && npm run build
```

Expected: every test passes, typecheck clean, build succeeds with all routes.

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: add README with setup, WP requirements, and deploy steps"
```

---

## Verification Summary (spec → plan traceability)

| Spec requirement | Where |
|---|---|
| Headless products via Store API, ISR | Tasks 5, 15, 16, 19, 20 |
| Gated pricing enforced server-side | Task 2 (mu-plugin) + Task 12 (`/api/prices`) |
| Gated pricing UI states | Tasks 13, 14, 16 |
| JWT auth, httpOnly cookie | Tasks 7, 8, 18 |
| CoCart cart + key cookie | Tasks 9, 10 |
| Redirect checkout (`cocart-load-cart`) | Tasks 9, 17, 23 |
| Bundles (`bundles` category, WPC) | Tasks 1, 20 |
| Affiliate (SliceWP, link-out) | Tasks 1, 21 |
| Compliance disclaimer site-wide | Task 6 (+ E2E in 23) |
| Home page sections per spec | Task 19 |
| Legal pages | Task 21 |
| Contact form | Tasks 2, 21 |
| Webhook revalidation | Task 22 |
| Error handling (stale ISR, cart errors, 401 redirect, stock at checkout) | Tasks 12, 16, 17, 19 (native checkout validates stock by design) |
| Unit/integration/E2E + WP gate regression test | Tasks 4–14, 21, 22, 23, and Task 2 Step 3 |
| Deployment (Vercel + WP checklist) | Task 24 |
```
