# Client feedback round ("últimos cambios") — spec

**Status:** 2026-09-24. **Current, not historical** — same carve-out as the other
non-historical files in `docs/superpowers/**`.

**Progress: ✅ Implemented 2026-09-24 (commits ed0030f..560ef73), NOT yet deployed.**
Decisions applied with the recommended defaults (D3a after discount, D3b all rates, D5
unaccent, D8a cover only, D8b PEPTIDES/RESEARCH_GUIDES/NEWS, D8c es-only allowed). **D9 is
resolved: SAME-DAY dispatch** (client decision, 2026-09-24), together with a fixed purity
claim and a product-level certificate with a visibility switch — see §9 "Client decisions".
Item 2 is fixed against its leading hypothesis but was never reproduced; item 6 is still
waiting on the client's copied details.

**Deploy order:** `migrate deploy` (unaccent, product form + certificate, blog) → API → storefront
immediately after (public batch shape changed; the storefront build prerenders `/blog`
against the API) → run `api:seed-shipping-2026-09-24` to switch on free shipping.
The dashboard ships in the same window: the error envelope gained an optional
`shortage` field that older web builds parse strictly, so until they are redeployed a
pack shortage shows the generic error instead of naming the component.

**Follow-up fixes (same day):** guest-cart merge keeps packs as packs and is one
transaction; stock is checked on whole-cart demand per variant; the pack panel names the
short component; Turnstile renders explicitly (shared in `libs/ui`) so it survives
client-side navigation in both apps.

**Source:** client PDF `ultimos cambios.pdf` (5 pages, Spanish, supplied 2026-09-24): 11
items, several with screenshots (storefront error boundary, blue buttons with dark text,
a competitor's "latest publications" blog strip, a competitor's product spec table, the
home FAQ on mobile, a pack add-to-cart failure).

**Read this first.** Five of the eleven items are bugs, not features, and every one of them
has a root cause identified in code below. Four of those five are one-to-ten-line fixes.
Treat them as a separate, first batch — they are what the client actually hits every day.
Two items (the affiliate-page menu and the error screen) are not reproducible from code
alone; each has a leading hypothesis and a specific thing to ask the client for.

---

## At a glance

| # | Item | Kind | Root cause / state | Size |
|---|---|---|---|---|
| 1 | Instagram icon in footer | Feature | Footer has Telegram/TikTok/mail inline-SVG icons; no Instagram | **Trivial** |
| 2 | Menu dead after visiting "Hazte afiliado" | Bug | Not confirmed. Leading hypothesis: hydration mismatch in the 249-option `Intl.DisplayNames` country `<select>` | **Small** (once confirmed) |
| 3 | Free shipping over €250 | Feature | Mechanism exists (`ShippingRate.freeOverSubtotal`), every rate seeded `null`; banner already promises it. Quote vs. checkout disagree on the subtotal basis. Checkout summary never shows shipping | **Small–Medium** |
| 4 | Edit stock from the inventory view | Feature | Adjust endpoint + `AdjustStockDialog` exist on the product page; inventory page is read-only; untracked variants cannot be adjusted at all | **Small–Medium** |
| 5 | Search doesn't work | Bug | (A) `ProductCatalog` freezes its first-render props in `useState` — searching from `/products` never updates the grid. (B) `ILIKE` over full HTML descriptions in both locales, no relevance ordering | **Small** (A) / **Small–Medium** (B) |
| 6 | "Algo ha ido mal" error screen | Bug | URL not in the screenshot; cannot pin from code. Several uncaught-by-design API throws on product/bundle pages | **Unknown — need the copied details** |
| 7 | Blue buttons show black text | Bug | Unlayered `a { color: inherit }` in `globals.css:85` beats Tailwind's layered `text-white` on every `<Link>` | **Trivial** |
| 8 | Blog section + admin | Feature | Nothing exists | **Large** |
| 9 | Product spec table + "Ver certificado de análisis" | Feature | COA upload/display already exists per variant-batch; no product-level purity/form/dispatch fields; copy conflicts with existing "siguiente día hábil" | **Medium** |
| 10 | FAQ heading overlaps questions on mobile | Bug | `.faq__aside { position: sticky }` never unset in the ≤760px single-column layout | **Trivial** |
| 11 | Pack sometimes can't be added though "in stock" | Bug | Strongest: API invents non-UUID cart-line ids for re-split pack lines → storefront `cartSchema.parse` throws → generic error, and the cart is poisoned for *every* later add. Plus: pack "in stock" signals read the pack's own variant, never its components | **Medium** |

**Recommended order:** 7, 10, 1, 5A, 11 (id fix + stock signal), 2 (after repro), 3, 4, 5B,
9, 8. Item 6 is waiting on the client.

---

## 1. Instagram icon in the footer

**Request:** *"añadir icono instagram abajo en footer — https://www.instagram.com/nexumlabs.eu/"*

**Current state.** `apps/storefront/src/components/footer.tsx:90-100` (`.footer__social`)
renders Telegram (`TELEGRAM_URL`, `:12`), TikTok (URL inline at `:94`) and a mail link to
`/contact`. There is no icon library in the storefront; every icon is a local inline-SVG
function component drawing with `currentColor` (`IconTelegram` `:16-25`, `IconTikTok`
`:27-36`, `IconMail` `:38-45`). Styling: `globals.css:572-575` (34px circle, 16px svg).

**Change.**
- Add `IconInstagram` (inline SVG, `stroke="currentColor"`, matching the others) and an
  `<a href="https://www.instagram.com/nexumlabs.eu/" target="_blank" rel="noreferrer"
  aria-label="Instagram">` in `.footer__social`, before TikTok.
- Hoist the URL to a module constant alongside `TELEGRAM_URL` (move TikTok's inline URL
  there too while touching it).
- Test: extend `footer.test.tsx` to assert the Instagram link's `href` and accessible name.

---

## 2. Menu stops working after visiting "Hazte afiliado"

**Request:** *"si quieres entrar a cualquier apartado del menu volviendo desde el apartado
de hazte afiliados, no deja ninguna opcion del menu"*

**Ruled out.**
- The `[locale]/[partnerSlug]/route.ts` vanity handler: static segments (`products`,
  `faq`, …) resolve before it, and it only ever redirects to `/`.
- `middleware.ts`: nothing affiliate-specific.
- Page overlays: `/affiliate` has no fixed/absolute layers; the `inert` overlays
  (`age-gate.tsx`, `cart-drawer.tsx`) live in the layout, not this page.

**Leading hypothesis — hydration failure in the country dropdown.** The one thing unique
to this page is `AffiliateApplicationForm` (`components/affiliate-application-form.tsx`),
whose `<select>` has ~249 options from `worldCountryOptions(locale)`
(`lib/countries.ts:146-155`): labels from `Intl.DisplayNames(...).of(code)`, sorted with
`localeCompare`. The page is statically prerendered in `node:20.19-alpine`; the browser
re-renders with *its* ICU data (Safari / iOS WebViews diverge most). Any differing label or
sort position is a text/attribute hydration mismatch across 249 nodes; with no Suspense
boundary React 19 falls back to a full client re-render of the root, and client-side
navigation from that state is unreliable. The checkout's country list uses the same
pattern but with 32 entries, which is why it is less exposed.

Secondary suspect: `TurnstileWidget` (`components/turnstile-widget.tsx:26-46`), which is
also on `/contact`, `/sign-in` and `/sign-up`. **If the menu also dies after `/contact`,
Turnstile is the stronger lead.**

**Step 1 — confirm (do this before writing any fix).** Open `/affiliate` in production,
ideally on Safari/iOS, with the console open; look for "Hydration failed" / "Text content
does not match". Ask the client which browser/device they use, and whether the same
happens after visiting `/contact`.

**Step 2 — fix, if the hypothesis holds.** Make the option list deterministic across
server and client: ship a static, pre-sorted `{ code, es, en }` country-name table
generated once (not computed via `Intl` at render). Rendering the list only after mount
also works but leaves a flash of an empty select; the static table is the root-cause fix
and makes `lib/countries.ts` the single owner of country names for checkout as well.

**Test.** A unit test asserting `worldCountryOptions` output is identical regardless of
the runtime's `Intl` (i.e. it no longer calls `Intl.DisplayNames`), plus a Playwright spec:
visit `/affiliate`, click a header nav link, assert the URL and heading changed.

---

## 3. Free shipping on orders over €250

**Request:** *"que el coste de envio sea gratis si es superior a 250 euros"*

**Current state.**
- The header marquee already advertises it (`messages/es.json:8`, `en.json:8`) — that is
  a string, not a rule. **Today the site promises something checkout does not do.**
- The mechanism exists: `ShippingRate.freeOverSubtotal Int?`
  (`libs/db/prisma/schema.prisma:1219-1220`), honoured for every rate type by
  `shipping-rate.selector.ts:136-146` (price → 0, `isFree = true`). Every seed writes
  `null` (`seed.ts:404,415`, `seed-shipping.ts:94`, `seed-shipping-2026-09-19.ts:101`).
  No admin UI edits shipping rates.

**Defects found that must be fixed together with this, or the threshold misbehaves:**
1. **Two different subtotal bases.** The quote endpoint uses
   `CartService.getShippingBasis` → `cart.totals.grandTotal`, i.e. **after discount**
   (`cart.service.ts:170`). Checkout uses the sum of `lineTotalGross`, i.e. **before
   discount**, and it also counts lines excluded from totals (`checkout.service.ts:129`).
   A discounted €260 cart can be quoted paid and charged free, or the reverse.
2. **Checkout summary never shows the chosen shipping.** The row renders
   `cart.totals.shippingTotal` (`checkout-form.tsx:476`) and the total renders
   `cart.totals.grandTotal` (`:480`); the cart always has shipping 0
   (`cart.service.ts:1080-1087`). The amount charged by Whop is right (the API recomputes
   the grand total), but the customer sees "Envío 0,00 €" and a total without shipping
   before being redirected. That is a mismatch between the displayed and charged amount,
   independent of this feature.

**Change.**
- **Decision D3a (recommended: after discount).** One basis, owned in one place: a single
  function in the shipping module that takes the cart and returns the qualifying subtotal
  (gross, after discount, counted lines only), called by both the quote endpoint and
  checkout. A threshold on the post-discount amount is the industry norm and prevents a
  coupon from pushing a €240 order into free shipping.
- **Decision D3b:** which zones/rates. Recommended: every rate in every zone (ES and EU),
  since the banner makes no geographic qualification.
- Set `freeOverSubtotal = 25000` via a new dated seed/data script (same pattern as
  `seed-shipping-2026-09-19.ts`), and run it against production.
- Checkout summary: show the **selected option's** price in the shipping row and
  `grandTotal + selected shipping` as the total — the same number the API will compute.
- Cart page and drawer: add a "Te faltan X € para el envío gratis" / "Envío gratis"
  hint. The threshold must come from the API (expose it on the shipping-options response
  or a small public config), **not** be hard-coded a third time in the storefront.
- Make the marquee copy read from the same value, or at minimum add a test that fails if
  the seeded threshold and the marquee disagree.

**Out of scope:** the `FREE_SHIPPING` discount type is still a no-op
(`discount-calculator.ts:18-20`). Not requested; noted so no one assumes it works.

**Tests.** Selector unit test at the boundary (24 999 vs 25 000 vs 25 001); a
checkout-service test proving a discounted cart uses the post-discount basis; a
quote-vs-checkout parity test on the same cart; `checkout-form` test that the displayed
total includes the selected shipping.

---

## 4. Edit stock from the inventory view

**Request:** *"necesito la opcion de poder modificar el stock desde el inventario"*

**Current state.**
- `GET /v1/admin/inventory` (`apps/api/src/modules/inventory/admin-inventory.controller.ts`)
  lists all variants (left join, so untracked ones show `tracked = false`). The dashboard
  page `admin/inventory/page.tsx` is read-only by design (comment `:33-37`).
- Stock *can* already be edited — on the product detail page, via `AdjustStockDialog`
  (`components/admin/adjust-stock-dialog.tsx`) → `adjustInventoryAction`
  (`lib/admin/actions.ts:346-359`) → `POST /v1/admin/products/variants/:id/inventory/adjust`
  (`admin-products.controller.ts:249-257`), which writes a ledger entry with `actorId`
  and a reason in one transaction (`product-inventory.service.ts:293-345`). The operator
  types the target count; the dialog computes the delta.

**Gaps.**
1. No action on the inventory rows.
2. **Untracked variants cannot be adjusted at all.** With no `inventory_item` row the
   guarded UPDATE matches nothing and the API answers
   `outOfStock("…below the quantity already reserved")` (`:316-320`) — wrong and
   misleading. Nothing creates the row after variant creation.
3. **Lost update.** The delta is computed from the `onHand` rendered on the page. If an
   order reserved/decremented in between, the result is not the count the operator typed.
4. The dialog shows one generic `stock.failed` for every error.

**Change.**
- Inventory page: an "Ajustar" row action opening the existing `AdjustStockDialog`
  (reuse, don't fork — the row already carries `variantId`, `sku`, `onHand`, `reserved`).
- API: make adjust **create the `inventory_item` row when absent** (upsert within the
  same transaction, `onHand = delta`, which must then be ≥ 0), so "untracked" means "no
  stock yet", not "cannot be stocked".
- API: accept an optional `expectedOnHand` on the adjust body; when present, the guarded
  UPDATE also requires `onHand = expectedOnHand`, and a mismatch returns a coded 409
  (`STOCK_CHANGED`) — the dialog then says "El stock ha cambiado, recarga". The dialog
  always sends it.
- Distinct error codes for "below reserved" and "stock changed", mapped in the dialog's
  messages (total `Record` over the enum, per the repo convention).
- Revalidate `/admin/inventory` as well as `/admin/products` after an adjust.

**Tests.** Service: adjust on untracked variant creates the row and a ledger entry;
`expectedOnHand` mismatch rejects and writes nothing; below-reserved still rejects.
Dashboard: row action opens the dialog; each error code renders its message.

---

## 5. Search

**Request:** *"el buscador de la web no busca bien, si buscas por ejemplo reta, no sale, o
cualquier producto, salen todos sin ordenar"*

The wiring is correct end to end: header `submitSearch` → `/products?q=` →
`products/page.tsx:86-94,140-145` → `fetchProducts({ search })` → contract `search` →
`product-query.ts:157-175` (`ILIKE`, escaped). Two independent causes produce exactly the
reported behaviour.

**Cause A — stale client state (the "shows everything" bug).**
`components/product-catalog.tsx:112-120` seeds `useState` from `initialProducts`,
`initialCursor`, `initialHasMore` and the category, and never re-syncs; `products/page.tsx:168`
renders it without a `key`. The header lives in the layout, so searching while on
`/products` is a soft navigation to the same route: the server returns the filtered list,
React keeps the old instance, and the grid still shows the full catalog. Only the
empty-state text reads `initialSearch`.

*Fix:* `key={`${search ?? ""}|${category ?? ""}`}` on `<ProductCatalog>` so a new query is
a new instance. Test: rerender the page component with a different `q` and assert the
grid shows the new results.

**Cause B — loose matching, no ranking (the "reta doesn't come up first" bug).**
Substring `ILIKE '%reta%'` over names, short descriptions and **full HTML descriptions in
every locale** matches "secretagogo", "discreta", "concreta", "interpreta"… Results then
use `sort: "manual"` (`product-query.ts:241-251`), so a name hit does not outrank a
description hit.

*Fix:*
- Rank: exact name/SKU → name prefix → name contains → short description → description.
  An `ORDER BY CASE …` score before the existing manual order.
- Search the **active locale's** name/description plus SKU, not every locale.
- Match descriptions on word starts (`~* '\mreta'`) rather than raw substrings; strip HTML
  is unnecessary if the word-start regex is used against the text.
- `unaccent` for accent-insensitive matching (requires the extension in a migration —
  **decision D5**: acceptable to add? Recommended yes; it is a stock Postgres contrib
  extension).
- Minimum term length 2.
- Results page heading "Resultados para «reta»" (translated).

Update `product-query.test.ts`, which pins the current SQL, and add an api-e2e case: a
product named "RETA" and one whose description contains "secretagogo" — searching "reta"
returns RETA first.

---

## 6. "Algo ha ido mal" error screen

**Request:** *"mira el error que sale aqui en esta imagen"* — the `[locale]/error.tsx`
boundary, signed in, URL not visible.

**What can be said from code.**
- Being signed in is almost certainly incidental: storefront pages don't call the API with
  the session; the header just fetches `/api/auth/session` client-side.
- Pages that deliberately let API failures reach this boundary: `bundles/page.tsx:63-74`,
  `products/page.tsx:147,161`, `products/[slug]/page.tsx:131,157` (anything non-404,
  including `fetchPackComponents`).
- Client-side candidates: the affiliate form (item 2), `checkout-form.tsx`, cart/drawer
  on an unparseable cart — **which is exactly what item 11's non-UUID line id causes**.
  If the client was on `/cart` or `/checkout` with a pack in the cart, item 11 is the
  explanation.

**Action.** Ask the client to tap "Ver detalles técnicos" → "Copiar detalles" and send the
text (URL, message, digest). Match the digest against the storefront container logs.
Re-evaluate after item 11 ships.

**Small improvement worth doing regardless:** the boundary currently shows the details
only if the clipboard copy fails. Render the text visibly inside the `<details>` too, so a
screenshot carries the URL and digest next time.

---

## 7. White text on blue buttons

**Request:** *"cambiar el color del texto de negro a blanco, el que esta en el cuadradito
azul"* — empty-cart "Ver catálogo", cart "Finalizar compra".

**Root cause.** `apps/storefront/src/app/globals.css:85`:
`a { color: inherit; text-decoration: none; }` sits outside any `@layer`. Tailwind v4 emits
utilities inside `@layer utilities`, and **unlayered styles beat layered ones regardless
of specificity**. So on every `<a>`/`<Link>`, `text-white` (and `text-accent`,
`hover:text-accent`) loses and the text inherits `--ink`. `<button>`s are unaffected.

**Fix (one line, sitewide).** Wrap the element resets in `@layer base { … }`. That fixes
every affected instance at once:

| Location | Element |
|---|---|
| `app/[locale]/cart/page.tsx:59-64` | Empty cart "Ver catálogo" |
| `app/[locale]/cart/page.tsx:145-150` | "Finalizar compra" |
| `components/cart-drawer.tsx:283-289` | Drawer empty-state browse |
| `components/cart-drawer.tsx:425-431` | Drawer "Finalizar compra" |
| `app/[locale]/checkout/processing/page.tsx:61-66` | Back to cart |
| `components/checkout-processing.tsx:185-190` | Continue shopping |
| `components/verify-email-panel.tsx:93-97` | Go to sign-in |
| `sign-in-form.tsx:469`, `sign-up-form.tsx:239`, `checkout-form.tsx:496`, `unverified-banner.tsx:111`, `products/[slug]/page.tsx:198,206,291`, `error.tsx:55` | `text-accent` / `hover:text-accent` links also rendering as ink today |

**Check after the fix:** any unlayered custom class that was relying on beating
utilities (e.g. `.btn--primary`, `globals.css:121`) keeps working — unlayered still wins
over utilities; only the `a` reset moves. Visually review the footer and nav links, which
currently inherit on purpose.

**Test.** Extend `apps/storefront` `globals` tests (the dashboard already has
`globals-layering.test.ts` for exactly this class of bug — mirror it): assert element
resets are inside `@layer base`.

---

## 8. Blog ("Nuestras últimas publicaciones")

**Request:** a home-page section like the reference (eyebrow, heading, subtitle, 4 cards
with cover image, category tag, title, excerpt, date; "Ver todos los artículos →"), posts
managed from the admin panel, for SEO; on mobile show one card and swipe for more.

**Current state.** Nothing exists — no model, module, dashboard page or route. (This was
item 15 of the 2026-09-15 spec, sized Large, not started.)

**Scope (v1).**

*Data* — `libs/db`:
- `BlogPost { id, slug (unique), status DRAFT|PUBLISHED, publishedAt?, coverObjectKey?,
  category (enum or short string), createdAt, updatedAt, authorId }`
- `BlogPostTranslation { postId, locale, title, excerpt, bodyHtml, metaTitle?,
  metaDescription?, coverAlt }` — same per-locale shape as `ProductTranslation`, so the
  existing fallback chain in `lib/catalog/view.ts` pattern applies (resolve locale → `es`
  → first).

*API* — new `blog` module:
- Public: `GET /v1/blog/posts?locale&limit&cursor` (published only, `publishedAt desc`),
  `GET /v1/blog/posts/:slug`.
- Admin (STAFF/ADMIN): CRUD, publish/unpublish, cover upload.
- Cover upload: the media module is product-bound (`MediaAsset.productId` required,
  key `products/{productId}/…`). Add a blog-scoped presign route with a `blog/{postId}/`
  prefix and the same image MIME whitelist, rather than loosening `MediaAsset`.
- Body sanitised with `libs/rich-text` `sanitizeRichText` on write. **Decision D8a:**
  inline images in post bodies? `img` is not in the allow-list today. Recommended v1:
  cover image only; inline images later.
- Revalidation: add `REVALIDATE_TAG_BLOG` (`libs/contracts/src/lib/support.ts`) and
  enqueue on publish/update/unpublish through the existing outbox topic.
- Add `"blog"` to `RESERVED_PARTNER_SLUGS`
  (`affiliates/dto/affiliate-link-admin.dto.ts:29-45`) — otherwise a partner could claim
  `/blog`.

*Dashboard* — `admin/blog` list + editor, modelled on `admin/categories`; body as the same
HTML textarea + `RichTextPreview` used for product descriptions; the existing DeepL
`translate-copy` helper to fill the other locale.

*Storefront*
- Home section before the FAQ (`app/[locale]/page.tsx`, ~`:516`), fetched in the existing
  `Promise.allSettled`; hidden entirely if there are no published posts. Header pattern
  copied from best-sellers (`:314-341`).
- Carousel: reuse the best-sellers scroll-snap viewport; blog card
  `flex-basis: 100%` (or ~88% to hint the next card) under the mobile breakpoint so
  exactly one card shows and swipes. 4 columns on desktop.
- `/blog` index and `/blog/[slug]` pages, `revalidate` + blog tag.
- SEO: `generateMetadata` (title/description/og:image/hreflang alternates), `BlogPosting`
  JSON-LD as a server component (pattern: `product-json-ld.tsx`), posts in `sitemap.ts`.
- All strings in `messages/{es,en}.json`.

**Decisions.** D8a above; **D8b** — category tags: fixed list (e.g. Péptidos, Guías de
investigación) as an enum, or free text? Recommended fixed enum, editable only by code,
so the tag chip is translatable. **D8c** — is an English version of each post required,
or can a post exist in Spanish only (and be omitted from `/en`)? Recommended: allow
es-only; `/en` lists only posts with an `en` translation.

**Tests.** Repo/service tests (published-only visibility, slug uniqueness, sanitisation),
api-e2e for public/admin endpoints and authz, storefront component tests for the section
(empty → hidden) and card, and a Playwright mobile-viewport check that one card is
visible.

---

## 9. Product spec table and certificate of analysis

**Request:** on every product, the same block as the Onyx reference: a 3-cell table
**PUREZA ≥99% HPLC · FORMA Liofilizado · DESPACHO El mismo día**, a checklist (probado por
terceros, certificado archivado, envío el mismo día, envío gratis > 250 €), the stock line,
and below it an optional **"Ver certificado de análisis"** button whose file the admin
uploads.

**Current state** (`app/[locale]/products/[slug]/page.tsx`):
- `:246-259` reassurance row: "Pureza X %" (if a batch exists) + "Analizado por lote".
- `:261-278` label/value list (Pureza / Método / Lote) only when a batch exists; the
  comment at `:263-266` notes "Forma" was omitted because **no field exists**.
- `:280` unconditional "Se envía el siguiente día hábil."
- `:282-295` "Ver certificado de análisis" link when `batch.coaUrl` is set.
- **COA upload is already built** (commit `e171825`): `batch-coa-field.tsx` in the product
  form records a lot and uploads a PDF (≤10 MB, private bucket) per **saved variant**.
- `Product` has no purity/form/dispatch fields; purity lives only on `Batch`.

**Problems with the existing COA path that the client will hit:**
1. The page shows the COA of the *first variant that has a batch*, not the selected one.
2. The link is a signed URL that **expires after 1 h**, but the page is ISR-cached, so a
   stale page can serve a dead link.
3. A new COA appears only after the 60 s revalidation window (no revalidation enqueued
   from `batches.service.ts`).

**Change.**
- New component `ProductSpecs` (server) rendering the 3-cell table + checklist, used by
  both the standard and pack panels' page.
  - **Pureza:** from the displayed variant's latest batch (`≥{purity}% {testMethod}`);
    fallback to a product-level `purityLabel` when there is no batch.
  - **Forma:** new product field `form` — enum `LYOPHILIZED | SOLUTION | CAPSULE | OTHER`
    (translated labels), default `LYOPHILIZED`, editable in the product form.
  - **Despacho:** sitewide copy (not per product).
  - Checklist: fixed translated lines; the free-shipping line only if item 3 has shipped
    (read the threshold from the API, never hard-code "250").
- COA link: point at a stable storefront/API route (e.g.
  `GET /v1/products/:slug/coa?variantId=`) that looks up the current batch and **302s to a
  freshly signed URL**. Fixes expiry and cache staleness in one place; the page never
  embeds a signed URL again. Use the **selected** variant's batch (the purchase panel is a
  client component; the link takes the selected `variantId`).
- Enqueue product revalidation when a batch/COA is created or updated.
- Keep the COA per variant-batch (it is the correct model — a certificate belongs to a
  lot), but the button remains optional exactly as requested: hidden when no COA.

**Decision D9 (blocking copy):** the client asks for "Despacho: el mismo día / Envío el
mismo día"; the site currently says "Se envía el siguiente día hábil". Which is true? (A
cut-off time, e.g. "el mismo día si pides antes de las 14:00", is the usual honest form.)
Do not ship a same-day claim without confirmation — it is a consumer-law promise.

**Tests.** `ProductSpecs` renders batch purity / fallback / form label per locale; COA
route 302s to a signed URL for the requested variant and 404s when none; product form
persists `form`.

### Client decisions (2026-09-24) — SUPERSEDE the per-variant design above

The design above shipped first (commit `6985760`) and was then reshaped by three client
decisions. Where this subsection and the text above disagree, this subsection wins.

1. **D9 resolved — DESPACHO is SAME DAY.** `product.specs.dispatch` is "El mismo día" /
   "Same day"; the checklist line is its own key, `product.specs.checklist.sameDayDispatch`
   ("Envío el mismo día" / "Same-day dispatch"), no longer "Despacho: {dispatch}".
   **Still contradicting it, deliberately NOT changed here** (shipping/legal/marketing copy,
   the client's to align): `legal.shipping.sections.0.text` ("se despachan en un plazo de
   24-48 horas"), `faq.items.3.answer` ("se despachan en 24-48 horas"), and the home page's
   `home.trust.2.stat`, `home.stats.3.num`, `home.why.3.body`, `home.steps.2.body`,
   `home.ctaChips.0` and `meta.description` ("24-48 h"), in both locales. No other
   product-page string says "siguiente día hábil".
2. **PUREZA is FIXED at "≥99% HPLC" on every product** (`product.specs.purityValue`, same in
   both locales). The per-variant batch purity, the lot line and the product-level
   `purityLabel` fallback are gone — `purityLabel` removed end to end (schema, contracts,
   DTOs, mapper, dashboard form, messages, tests). "Probado por terceros" is unconditional.
   The `20260924140000` migration was **edited in place and renamed**
   (`…_product_form_and_purity_label` → `…_product_form_and_coa`) rather than followed by a
   drop migration, because it had not been applied to any persistent database — the local
   dev database was checked with `prisma migrate status` and listed it as pending.
3. **ONE CERTIFICATE PER PRODUCT, with a visibility switch.** New columns
   `Product.coaObjectKey` (nullable) and `Product.showCoa` (default `false`), in the same
   migration as `form`. The admin uploads the PDF on an existing product
   (`POST /v1/admin/products/:id/coa/upload-url` → PUT → `POST /v1/admin/products/:id/coa`,
   `DELETE /v1/admin/products/:id/coa` to remove; STAFF/ADMIN; the batches module's
   schemas — `application/pdf` only, ≤ 10 MB, server-chosen key `coa/products/{productId}/…`
   — and its private bucket). "Mostrar certificado de análisis" is a checkbox saved with
   the product (a `Switch` would commit on flip, which the Save-button form does not do).
   Every upload/replace/remove enqueues a storefront product revalidation; toggling purges
   as an ordinary product update. The public payload exposes only
   `hasCoa = showCoa && coaObjectKey != null` at PRODUCT level — never the key or a signed
   URL — and the admin payload carries `showCoa` plus a freshly signed `coaUrl`. The
   storefront shows the "Ver certificado de análisis" button (with a document icon) and the
   "Certificado de análisis archivado" checklist line iff `product.hasCoa`. The redirect is
   now `GET /v1/products/:slug/coa` (no `variantId`; a stale page's `?variantId=` is ignored,
   not refused) → 302 to a 5-minute signed URL, `Cache-Control: no-store`, 404 when the
   certificate is missing **or hidden**. The per-variant public `batch.hasCoa` and the
   selected-variant plumbing that fed purity/lot/COA are removed; the free-shipping line
   still reads the API threshold client-side.

   The admin **batches module is unchanged** (lot records and their own COA upload stay as
   admin data) but no longer drives the storefront; its comments say so. The public batch
   still carries the lot record, minus any COA field.

**Deploy note (adds to the one at the top):** the public product shape changed again
(`hasCoa` moved from the batch to the product; `purityLabel` gone), so API and storefront
still ship together, and the dashboard must ship with them (it parses the admin product
with the new `showCoa`/`coaUrl` fields and drops `purityLabel`).

---

## 10. FAQ heading overlaps the questions on mobile

**Request:** *"esta parte se junta con la otra en el movil"*

**Root cause.** `globals.css:443` `.faq__aside { position: sticky; top: 100px; }`. At
≤760px `.faq__grid` collapses to one column (`:784`) but the aside stays sticky; its sticky
range becomes the whole grid, so while scrolling it pins 100px from the top and slides
over the questions (no background, and positioned → painted above the list).

**Fix.** Inside the existing `@media (max-width: 760px)` block:
`.faq__aside { position: static; }`. Only `components/home/home-faq.tsx` uses it; the
`/faq` page does not.

**Test.** Playwright at a 390px viewport: scroll into the FAQ and assert the aside's
bounding box does not intersect the first question's.

---

## 11. Pack "can't be added" although it shows in stock

**Request:** *"no me deja añadir algunos productos a veces, no sé por qué, y sale que están
en stock"* — screenshot: RETA ELITE PACK (5×20 mg), add-on "Toallitas con alcohol" ticked,
"No se pudo añadir al carrito. Inténtalo de nuevo."

**Key fact.** A stock/availability failure does **not** show that message — the API throws
un-coded `ConflictException`/`NotFoundException`, which `lib/cart/add-error.ts:26-39` maps
to "Este producto ya no está disponible". The generic message means a 500, a network
failure, or a **response the storefront could not parse**.

**Cause 1 (strongest) — invented non-UUID cart-line ids.** When presenting a pack,
`cart.service.ts:1040-1054` re-splits the pack price across components; if the fresh split
yields more sub-lines than are stored (e.g. a component price/tier changed so "5 @ x"
becomes "3 @ x + 2 @ x+1"), it fabricates
`id: "${packInstanceId}:${variantId}:${index}"`. `cartItemSchema.id` is
`z.string().uuid()`, so `cartSchema.parse` in `lib/api/http.ts:261-268` throws a
`ZodError` → generic message. The API returned 200 and **did** write the line. From then
on **every** cart response for that customer fails to parse — adding any product,
opening the cart (→ possibly item 6's error screen). "Sometimes, some products" fits
exactly.

*Fix — root cause, not the symptom:* the cart response must never contain a line that is
not a stored row. When presentation and storage disagree, the pack is stale: re-split and
**persist** the pack's lines (delete + createMany, the path `addPack` already uses) inside
the read, or flag the pack line with a `PACK_REPRICED` problem and present stored rows
as-is. Recommended: persist the re-split — the stored rows then match what the customer
will be charged, and positional matching (below) stops mattering. Never widen the
contract to accept non-UUID ids.

**Cause 2 — the "in stock" signal reads the wrong thing.** `PackPurchasePanel` shows no
stock state and never disables the button; product-card `isPurchasable`
(`lib/catalog/view.ts:133-135`) and JSON-LD availability read **the pack's own variant**.
The API checks each **component** at `recipeQty × packQty` (×5 for RETA) against
`onHand - reserved`, treating a missing inventory row as 0 (`cart.service.ts:388-393`,
`prisma-cart.repository.ts:291-296`).
*Fix:* compute pack availability in the API from components
(`min(floor(available_c / qty_c))`) and expose it on the public pack payload; the panel,
card and JSON-LD read that. Out → disabled button with "Agotado"; the error on 409 names
the component ("RETA: solo quedan 3 unidades").

**Cause 3 — quick-add bypass.** `QuickAddButton` on a pack card adds the pack's own
variant as an ordinary line (`quick-add-button.tsx:88-96`), skipping components, stock and
the price split; `addItem` has no pack guard. *Fix:* the card routes packs to
`addPack`; the API rejects `addItem` on a `PACK` variant with a coded 409.

**Cause 4 — partial success with add-ons.** `pack-purchase-panel.tsx:71-89` adds the pack,
then each add-on sequentially; an add-on failure shows the same alert though the pack was
added. *Fix:* report which step failed and refresh the cart either way.

**Also confirm in production:** migration `20260916100000_pack_component_quantity` is
applied (without it, `loadPackComponents` fails or a ×5 split hits a duplicate key → 500).

**Related, lower priority:** the pack stock check ignores the same component already in
the cart standalone or in another pack (overselling is then caught only at checkout
reservation); stored/fresh sub-lines are matched by position though `createMany` gives
equal `createdAt`, which can raise a false "price changed" notice.

**Tests.** Cart service: a pack whose component price changed after it was added returns
only UUID line ids (and persisted rows); `addItem` on a PACK variant → 409; component
shortage → coded error with component name. Storefront: pack panel disabled when
unavailable; add-on failure after pack success shows the specific message.

---

## Decisions needed from the client

| Id | Question | Recommendation |
|---|---|---|
| D3a | Is the €250 threshold on the total before or after discount codes? | After discount |
| D3b | Free shipping to all zones (Spain and EU), all carriers? | Yes, all |
| D5 | (Internal) OK to enable Postgres `unaccent`? | Yes |
| D8a | Images inside blog post bodies in v1? | Cover image only in v1 |
| D8b | Fixed blog categories or free text? | Fixed list — client to supply names |
| D8c | Spanish-only posts allowed? | Yes; `/en` shows only translated posts |
| D9 | Same-day dispatch or next business day? Cut-off time? | **Resolved 2026-09-24: same day** (no cut-off given) — see §9 "Client decisions" |
| — | Item 2: which browser/device; does it also happen after `/contact`? | — |
| — | Item 6: send the "Copiar detalles" text | — |
