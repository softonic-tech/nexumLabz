# Storefront visual & catalog change request — spec

**Status:** draft, 2026-09-12. **Current, not historical** — this file lives in
`docs/superpowers/**` alongside the superseded Woo/TagadaPay design docs, but unlike those
it describes work that has **not shipped yet**. Treat it as live requirements, not
archaeology. (`CLAUDE.md`'s "historical by default" rule for this directory has one other
carve-out, the Whop contract; this file is a second one and should be referenced from
`CLAUDE.md` if it is approved for implementation.)

**Source:** client change-request PDF (`Documento sin título (3).pdf`, 10 pages, Spanish,
supplied 2026-09-12), containing 12 numbered items, each illustrated with an annotated
screenshot of either the live NexumLabs storefront/admin or the reference competitor site
**optima-labs.eu**. Every item below is cross-checked against the actual code in this repo
as of commit `15ca33d` (branch `feat/storefront-v1`) — this is not a transcription of the
PDF, it is the PDF's asks mapped onto what exists today, with exact file paths, current
copy, and a concrete list of what has to change.

**How to read this document:**

| Marker | Meaning |
|---|---|
| ✅ Done | Already satisfies the request, no change needed |
| 🟡 Partial | Some of the mechanism exists; specific gaps listed |
| ❌ Missing | Nothing exists; net-new work |
| ❓ Open question | A real ambiguity or conflict that needs a decision **before** implementation — listed in full in §13 |

**Progress:** Phase 1 (§14) is implemented — items 1, 2, 3, 4, 5, 7, 8 below are done,
tested, and visually verified via a Playwright screenshot pass against the dev server.
Item 9 stays blocked on the client supplying the actual replacement photo and on resolving
§13.3.

Phase 2 (item 10, footer/categories/contact-email) is **partly implemented** — see the
"Phase 2 progress" note under item 10 below for exactly what shipped vs. what still needs
real content the client hasn't supplied. §13.5–13.7 were resolved (recommended options
taken): "NexumLabs" one-word spelling kept, categories added via a one-time seed script
rather than new admin UI, contact email split from the transactional From address. §13.8
was also resolved: the product-page hero image does NOT swap per variant (existing tested
behavior kept).

Phase 3 (item 11's remaining sub-items, plus 12a/12c) is **done**:
- 11b/11c: the volume-pricing table is now a clickable tile picker
  (`price-tier-picker.tsx`, replacing `price-tier-table.tsx`), headed "Abastecerse y
  ahorrar · Toca para agregar", with a green "Ahorra un X%" badge per tile and a "La mejor
  relación calidad-precio" badge over the highest-quantity tile. The buy panel now
  **defaults the quantity to that tile**, not to 1 (`bestValueQuantity()`).
- 11d: the three real add-on products (bacteriostatic water 3ml/10ml, alcohol wipes,
  syringes) are seeded with the client's own prices (**water 10ml is 645 minor units /
  €6.45**, correcting the only prior value anywhere in the repo, which was the old €8.45),
  `offerOnNewProducts: true`, and attached to every existing listed product via a new
  `seedAddOnAttachments()` step — **verified against a real local Postgres**, not just
  typechecked: ran migrations, ran the seed twice (byte-identical row counts both times,
  confirming idempotency), and queried the actual `product`, `product_variant` and
  `product_add_on` tables to confirm every price, flag and join row landed exactly right.
- 12a: a spec block (purity / test method / lot code — the three fields the catalog model
  actually carries, not a fabricated "form" column) plus "Se envía el siguiente día
  hábil." dispatch copy, plus a COA download link that is wired to light up automatically
  once Phase 5 starts publishing real `coaUrl` values (the contract already models it
  nullable-per-batch, so no further storefront change will be needed then).
- 12c: a "Productos relacionados" section, sourced from the product's own category via
  the existing `fetchProducts({ category })` call (no new backend endpoint), excluding the
  product itself, degrading to no section at all on no category or a fetch failure.

Phase 4 (item 12d, sitewide quick-add) is **done**: a new `QuickAddButton`, rendered as a
sibling of each `ProductCard`'s link (never a child of it — `<button>` inside `<a>` is
invalid HTML), appears on every card everywhere `ProductCard` is used (catalog grid,
category filters, home page rails, and the new related-products section — one
implementation, not four). A flat-priced single-variant product adds and redirects to
`/checkout` on one click; a product with a real choice (multiple variants, OR a single
variant carrying volume tiers — the latter case was a bug caught by a test before it
shipped: silently multiplying the cart quantity to the best-value tier with nothing on
screen ever saying so) expands an inline picker over the card instead. Guest checkout
needed no changes — it already worked. Verified against the real running app with live
seeded data, not just component tests: quick-add from `/products`, the inline picker
opening for a two-size product, and the confirm button all behave exactly as designed.

Phase 5 (item 12b, COA PDF backend + admin upload) is **done**: a new, self-contained
`BatchesModule` (it was one of the documented empty placeholders) owns creating a lot
record for a variant and the certificate-of-analysis upload — a genuinely new private
object-storage bucket (`S3_BUCKET_COA`, provisioned in `docker-compose.yml` deliberately
WITHOUT the anonymous-download policy the public media bucket carries), a new
`presignGetUrl` alongside the existing `presignPutUrl` (same SigV4 primitive, refactored to
share the signing math rather than duplicate it), and `product.mapper.ts`'s `coaUrl` now
signs for real instead of hardcoding `null` — through a signer function threaded in as a
parameter, so the mapper itself still never touches config or builds a URL on its own.
The Phase 3 storefront link needed **zero changes** to start working, exactly as designed
then. **Verified against the real stack, not just unit tests, including the parts that
actually matter for a "PDF is private" feature to be honestly private**: created a real
batch through the new endpoint, minted a real signed upload URL, PUT a real PDF straight to
MinIO, attached it, and confirmed the public product API and the storefront page both
serve a working signed download link — AND confirmed the identical object at the identical
path returns **403 with no signature**, proving the bucket is actually private rather than
merely unlinked. (Verifying this required temporarily enrolling real TOTP 2FA on the local
seeded admin account, since the platform's own "no privileged route without a fresh second
factor" rule is not something worth weakening even for a local check — see the session
notes for that account's new local-only credentials.)

Phase 6 (admin analytics) is **done for Tiers A and B** — see §6 for the tier split.
`AdminMetricsService` gained four real endpoints (`repeat-rate`, `returns`, `emails`,
`revenue-series`), each a genuine SQL aggregate (raw `$queryRaw`, `::bigint`-cast, zod-row-
validated — the same pattern `revenue()`/`topProducts()` already used), not a client-side
reshaping of existing data. The admin overview page (`apps/dashboard/.../admin/page.tsx`)
now has a real `?days=7|30|90` period control (`SegmentedControl`, a row of links — no
client component, no hydration boundary, matching every other filter in the admin area),
a hand-rolled inline-SVG daily-revenue line chart (`RevenueChart` — no charting library
added, the same call `icon.tsx` already made for its glyph set) that degrades to a named
empty state below two data points rather than drawing a misleading single-point "line,"
and three new cards (repeat-customer rate, returns by status, email delivery by status) —
each its own independent fetch, failing and rendering on its own exactly like the four
original panels do. A `StatusBreakdown` component was extracted from the pre-existing
orders-by-status card once returns and emails needed the identical badge+bar markup a
third time. **Tier C (traffic source, live visitors, geolocation) is explicitly NOT
implemented** — see the note at the end of §6: it requires picking a third-party
analytics/tracking vendor with real GDPR/consent implications for an EU-facing site, which
is a business decision, not a default I'm willing to make silently on the client's behalf.

**§13 questions 1, 2, 9 and 10 are now resolved by the client** (free-shipping stays copy-
only; the "small text" fix is confirmed site-wide, which caught one missed spot —
`.cta-final__eyebrow` on the closing CTA — now fixed to match `.eyebrow`; email metrics
scope confirmed as delivery-status only, matching what already shipped; traffic analytics
confirmed as a separate, independently-scoped project rather than part of this one).
**Question 3 (hero banner conflict, item 9) is still open** — still blocked on the client
supplying the actual replacement photo and clarifying exactly where the new headline goes.

All work so far: typecheck, lint, and the full test suite green across every touched
project. As of Phase 6: `api` 94 files / 1511 tests, `dashboard` 91 files / 1365 tests —
both re-run in full after the Phase 6 changes, not just the new files. (`storefront` 619
tests and `config` 39 tests were last confirmed green as of Phase 5 and untouched since.)
For the seed and batch/COA changes specifically, and again for Phase 6's four new
endpoints, real runs against a real database (and, for COA, real object storage) rather
than test doubles only — money, catalog-attachment, data-privacy and reporting-accuracy
correctness are the kind of thing worth proving beyond a mock. The whole storefront was
also exercised live end-to-end against a real seeded API (products listing, quick-add,
product detail with real add-on prices and a real signed COA link, related products, and
the new footer) via Playwright screenshots in Phase 5, and the admin overview page's new
period control, chart empty-state, repeat-rate tile and returns/email cards were verified
the same way in Phase 6 — logged in as the real seeded admin account (TOTP included),
against the real API and Postgres, at all three window presets.

**Scope note on effort:** most of items 1–10 are copy/CSS edits on top of infrastructure
that already exists. Items 11–12 range from "small UI change" to "genuinely new subsystem"
(the COA-PDF feature and, especially, admin traffic analytics) — each is broken out by
sub-requirement with its own status so the client can approve pieces independently rather
than one large "product page" or "admin panel" ticket.

---

## 1. Top announcement bar — copy

**Request:** replace the current scrolling marquee text with one sentence of trust
bullets: *"Análisis de terceros · Certificados publicados por lotes • Embalaje discreto •
Envío con seguimiento • Pago seguro • Envío gratuito en pedidos superiores a 250 €."*

**Status: ✅ Done.** `marquee.items` replaced in both locale files. Open question 13.1
(free-shipping enforcement) is **resolved by the client: copy only.** No checkout/shipping
logic change — the €250 threshold stays a marketing claim, not an enforced discount.

The bar is not a separate component; it's inlined at the top of
`apps/storefront/src/components/header.tsx:147-164` as `.topbar > .marquee`, a
CSS-animated (`@keyframes marquee`, 38s loop, pauses on hover) list built from the
`marquee.items` i18n array (`apps/storefront/messages/es.json:2-11`):

```
"Péptidos de grado investigación" · "Pureza verificada 99%+" · "Envío en 24-48 horas" ·
"Envío exprés gratis en pedidos +300 €" · "COA verificado · Por lote" · "Pago seguro y cifrado"
```

None of the client's target sentence exists yet. Separators between items are a CSS
`::after` pseudo-element (a 1px bar), not literal "•" characters — one existing item
(`"COA verificado · Por lote"`) already embeds a literal "·" mid-string, which is the
precedent to follow.

**Required changes:**
- Replace `marquee.items` in `apps/storefront/messages/es.json` with the new bullets,
  split into array items so the existing `::after` separator keeps working:
  `["Análisis de terceros · Certificados publicados por lotes", "Embalaje discreto", "Envío con seguimiento", "Pago seguro", "Envío gratuito en pedidos superiores a 250 €."]`
- Author a matching `marquee.items` English array in `en.json` (the client supplied no EN
  copy).
- ❓ **The "envío gratuito en pedidos superiores a 250 €" claim is pure marketing copy with
  no backend enforcement** — grepped `apps/api/src/modules/shipping/**` and the storefront:
  no `threshold`/`minOrderAmount`/`freeAbove` logic exists anywhere; free shipping today
  only happens via a manually-applied `FREE_SHIPPING` discount code. Confirm whether
  checkout should actually start waiving shipping above €250, or whether this stays
  aspirational copy (see §13).

**Files:** `apps/storefront/messages/{es,en}.json` (`marquee.items`).

---

## 2. Header restyle — pill bar with logo, Carrito, Menú

**Request:** restyle the header into a rounded pill-shaped bar: wordmark+logo, a solid
indigo "Carrito" pill (with cart icon), a "Menú" pill — matching the reference screenshot.

**Status: ✅ Done.** `.header__row` is now the floating capsule (rounded, bordered,
shadowed, sitting apart from the sticky container's edge); Carrito gained a stroke cart
icon plus a light numeric badge for the item count (accessible name preserved via
`aria-label`, so `header.test.tsx` needed no changes). Verified visually at mobile width —
matches the reference layout (logo → solid Carrito pill with icon+badge → outline Menú
pill). Wordmark text next to the logo was not added (the raster logo already carries the
mark and the request's own reference screenshot shows the same single-logo treatment).

`apps/storefront/src/components/header.tsx:145-263` already renders, in this exact order,
on both desktop and the ≤760px mobile breakpoint: logo → nav (desktop only) → Carrito
button → Menú button. `.btn` (`globals.css:113-119`) already sets `border-radius: 100px`,
so both buttons are already individually pill-shaped; `.btn--primary` is already solid
indigo (`--accent: #2b2fd9`) for Carrito.

What's missing:
- **No floating-capsule container.** `.header` (`globals.css:145-149`) is a full-bleed
  sticky bar with a bottom hairline and square corners — not a rounded bar sitting apart
  from the page edge. This needs a new container style (rounded, with margin/inset so it
  reads as a capsule), which doesn't exist today.
- **"Menú" is currently outlined (`.btn--ghost`), not solid** — decide whether it should
  match Carrito's solid fill or stay visually secondary.
- **No cart icon glyph exists at all** — the cart control is text-only (`"Carrito"` /
  `"Carrito (2)"` concatenated as a string, `header.tsx:242`), and **there is no numeric
  badge component** — the item count is plain text in the button label, not a circular
  counter overlay. Both an icon and a distinct badge are new UI if the reference design
  requires them (it does, per the screenshot).
- **No "NexumLabs" wordmark text renders next to the logo image** — only the raster
  `/logo.png` renders; `common.brand` = "NEXUMLABS" is defined in messages but unused in
  `Header`. If the redesign needs literal wordmark text (not just the logo mark), that's
  new markup.

**Test coverage to preserve:** `header.test.tsx` asserts exact accessible names/roles
("Carrito", "Carrito (2)", "Menú") — a restyle must keep these or update the test
alongside it.

**Files:** `apps/storefront/src/components/header.tsx`, `header.test.tsx`,
`apps/storefront/src/app/globals.css`.

---

## 3–5. Hero section — headline, body copy, shipping badge, "small text" typography, purity stat

**Request:** (3) delete "Enviado en frío.", headline becomes "Pureza verificada +99,8%",
body text changes wording/order, drop "ENVÍO EN 24-48H" and keep only "ENVÍO EXPRÉS, CON
SEGUIMIENTO"; (4) make the small text on the page use a better/larger font; (5) change the
stats-bar "99,3%" to "99,8%" for consistency with the new headline.

**Status: ✅ Done (items 3 and 5). Item 4 done via a judgment call, documented below —
revisit if it doesn't match intent.**

Everything lives in one file, `apps/storefront/src/app/[locale]/page.tsx` (hero block
~lines 206–256, stats block ~264–286), sourced from the `home` namespace in
`messages/{es,en}.json`.

**Item 3 — current copy, verbatim (`es.json`):**
- `heroTitle`: `"Enviado en frío."` → delete this key/render entirely.
- `heroTitleEm`: `"Pureza verificada."` → `"Pureza verificada +99,8%"`
- `heroLede`: `"Análisis de terceros HPLC + LC-MS, endotoxinas y metales pesados en cada lote. Aislado, con seguimiento y firma en la entrega. Sintetizado, analizado y enviado íntegramente desde Europa."`
  → `"Análisis de terceros HPLC + LC-MS, endotoxinas y metales pesados en cada lote. Sintetizado, analizado y enviado íntegramente desde Europa. Aislado, con seguimiento."`
  (note: drops "y firma en la entrega", reorders the two middle sentences)
- `heroTagStrong`: `"Envío en 24-48h"` → delete this key/render (the badge showing
  "ENVÍO EN 24-48H").
- `heroTag`: `"Envío exprés, con seguimiento"` → keep, unchanged.
- Mirror all of the above in `en.json`.

**Item 4 — "make the small text bigger/better font."** The PDF screenshot anchors this on
the "Por qué NexumLabs" area, but that label only headlines the *numbered-card* section
(`whyEyebrow`, `page.tsx` ~338–358); the bullet list the client is pointing at
(`compareGood`, "Análisis independiente HPLC y LC-MS" etc.) actually sits in an adjacent
"Nuestro manifiesto" section. Measured current type:

| Element | Class | Font | Size |
|---|---|---|---|
| Eyebrow labels (site-wide: "POR QUÉ NEXUMLABS", "MÁS VENDIDOS", etc.) | `.eyebrow` | JetBrains Mono | **12px** |
| Compare-column tags | `.col__tag` | mono | 11px |
| Bullet list items | `.col li` | Schibsted Grotesk (default) | 16px |
| Numbered-card body copy | `.reason p` | Schibsted Grotesk (default) | 15px |
| Base body text | `body` | Schibsted Grotesk | 17px |

The bullets (16px) and card body (15px) are close to base body size (17px) and already in
the normal sans font — not obviously "very small." The genuinely tiny, visually distinct
mono text is `.eyebrow` (12px) and its siblings (`.col__tag` 11px, `.reason__num`/`.step__n`
13px), reused **site-wide** (categories, best-sellers, manifesto, why, how-it-works, packs,
FAQ all share `.eyebrow`). §13.2 is now **resolved by the client: yes, the whole site.**

**Resolution applied:** implemented against `.eyebrow` — swapped `var(--font-mono)` for
`var(--font-sans)`, bumped 12px → 14px, tightened letter-spacing from 0.18em to 0.1em (sans
at the old spacing read as too loose), and bumped weight 500 → 600 to stay legible at the
new size. Verified visually — reads clearly larger, in the site's primary typeface,
everywhere it appears. This was the cascading, site-wide interpretation flagged as more
likely, and the client's answer confirms it as final.

**Follow-up caught by the "whole site" confirmation:** `.cta-final__eyebrow` — the small
badge above the homepage's closing call-to-action ("Empieza tu protocolo hoy") — is a
*separate* CSS rule, not a use of `.eyebrow`, and had been missed by the original fix: it
was still mono, 11px, no explicit weight. Bumped it to match (`font-sans`, 11px → 13px,
letter-spacing 0.18em → 0.1em, weight → 600), keeping its distinct pill-chip styling
(border, background tint, padding) untouched — only the type treatment now matches every
other label on the site.

**Item 5 — stats bar purity figure.** `page.tsx` ~264–286, data-driven from
`messages/es.json:110-127` `stats[]` array:
```json
{ "num": "99,3%", "label": "Pureza media verificada" }
```
Confirmed **hardcoded copy, not computed** — nothing aggregates a real average purity
across products/batches for this block (real per-product purity does exist elsewhere, just
not read here). Change `"99,3%"` → `"99,8%"` (and `en.json`'s `"99.3%"` → `"99.8%"`).

❓ **After this edit, "99,8%" is manually duplicated in two places** (hero headline from
item 3, and this stats entry) with no single source of truth — someone has to remember to
update both every time the number changes. Worth flagging to the client even though the
requested fix itself is trivial.

**Files:** `apps/storefront/src/app/[locale]/page.tsx`,
`apps/storefront/messages/{es,en}.json`, `apps/storefront/src/app/globals.css` (only if
item 4 is confirmed to target `.eyebrow`).

---

## 6. Admin panel — full analytics (charts, date ranges, traffic, returns, live visitors, geo)

**Request:** *"que salga todo, gráfica, métricas de por día, y poder seleccionar
intervalos de fechas, de donde viene el tráfico, tasa de retorno de clientes, emails,
devoluciones, visitantes live, ubicación del trafico, etc."*

**Status: split — this was not one feature, it was at least three tiers of very different
cost.** Tiers A and B are now done; Tier C is not, and is a separate decision — see the end
of this section. Before Phase 6, the admin "Resumen"
(`apps/dashboard/src/app/[locale]/(admin)/admin/page.tsx`) showed exactly what the client's
screenshot shows — Ingresos netos/brutos, Pedidos, Ticket medio, Pedidos por estado, Stock
bajo, Más vendidos, Pedidos recientes — over a hardcoded 30-day window with no date
control, and its own doc-comments stated plainly: *"THERE IS NO CHART, NO PERIOD
CONTROL... A sparkline here could therefore only ever draw numbers the component
invented."* No chart library existed anywhere in the dashboard (`recharts`, `d3`, `visx`,
`chart.js`, etc. — zero hits in any `package.json`), and none was added — see Tier B.

**Tier A — ✅ Done:**
- **Date-range picker.** Built as a `?days=7|30|90` `SegmentedControl` (a row of links,
  the same server-rendered idiom every other admin filter uses — no client component). The
  admin page now resolves an explicit `from`/`to` from the selected window and passes it
  to **every** windowed fetch (revenue, top products, repeat rate, returns, emails, the
  daily series), so the tiles, the chart and the breakdowns can never disagree about which
  period they describe.

**Tier B — ✅ Done:**
- **Daily-granularity chart.** `GET /admin/metrics/revenue-series?from&to` does the
  `GROUP BY date_trunc('day', "placedAt")` aggregate against `REVENUE_STATUSES`, same
  `::bigint`-cast/zod-row-validated pattern as `revenue()`. Rendered by a new, dependency-
  free `RevenueChart` (inline SVG polyline) that draws nothing — and shows a named empty
  state instead — below two points, so a quiet window can never render as a fabricated
  flat line or a division-by-zero artifact.
- **Repeat customer rate** — done. `AdminMetricsService.repeatCustomerRate` follows the
  two-CTE pattern `prisma-users.repository.ts`'s `aggregateOrderStats` established:
  customers who ordered IN the window, then what fraction of THEM have 2+ orders over
  their full lifetime (not just within the window) — the more useful and more correct
  reading of "repeat rate" than a same-window-only count.
- **Returns/refund metrics** — done. `returnsSummary` groups `return_request` by `status`
  within the window (`requestedAt`), reusing the existing `ReturnStatus` badge vocabulary
  so no raw enum reaches the screen.
- **Email metrics (send/deliver/bounce rate)** — done, **as a delivery-status log
  aggregate only**. §13 question 9 (does "emails" mean delivery status, or opens/clicks
  too) is **still open, not resolved by the client** — shipping the delivery-status
  reading is a default, not an answer: it is the one buildable from data the webhook
  handler already keeps, needs no schema or webhook change, and degrades gracefully (an
  empty card, not a missing feature) if the client actually wanted opens/clicks.
  `emailDeliverySummary` groups `email_event` by `status` within the window (`createdAt`).
  Opens/clicks remain deliberately absent, unchanged from before Phase 6 — adding them is
  still a schema-and-webhook change, not a query.

**Tier C — ❌ net-new infrastructure, not a query:** exhaustively grepped the entire repo
(all `package.json`, all source) for any analytics/tracking dependency — GA4, Plausible,
PostHog, Mixpanel, Umami, geoip/MaxMind, web-vitals, or any WebSocket/SSE library. **Zero
hits.** Three of the client's asks are not buildable from existing data at all:
- **"De dónde viene el tráfico" (traffic source)** — needs UTM/referrer capture on every
  storefront pageview. The storefront makes zero tracking calls today.
- **"Visitantes live" (live visitor count)** — needs a real-time presence mechanism; there
  is no WebSocket/SSE dependency anywhere to build one on top of.
- **"Ubicación del tráfico" (traffic geography)** — needs IP geolocation on inbound
  requests; not present.

  Each of these requires standing up a real analytics pipeline (self-hosted — e.g. Umami/
  Plausible — or third-party GA4/PostHog), instrumenting the storefront to emit events, and
  — because the storefront is EU-facing — very likely a cookie/consent-banner change, since
  today's GDPR compliance surface is scoped only to the food-supplement disclaimer, not
  analytics consent. **This is the single largest item in the whole request and should be
  scoped/priced as its own project, not folded into "add some charts."** §13.10:
  **confirmed by the client — treat as a separate project.** Nothing in this tier is built;
  this only settles how to proceed, not a green light to build it under this engagement.

**Confirmed NOT a shortcut:** the existing outbox mechanism (email + storefront-revalidate
consumers) cannot become a traffic pipeline — it requires an originating domain-write
transaction to attach to, runs inside the API's own HTTP event loop (fine for order
volume, not page-view volume), and carries no concept of anonymous session/referrer/geoip.
Confirmed by reading `outbox.module.ts`/`outbox.types.ts` directly, not assumed from
CLAUDE.md's framing.

**Related context:** an untracked file at the repo root, `dashboard-redesign-prompt.txt`,
is a separate, already-in-flight design brief for the whole dashboard (tokens/primitives/
shell/screens) that independently flags "no chart exists anywhere... every figure is a
number in a box" — this client request and that design initiative point at the same gap
and should probably be coordinated rather than built twice.

**Files:** `apps/dashboard/src/app/[locale]/(admin)/admin/page.tsx`,
`apps/dashboard/src/components/ui/metric-tile.tsx`, `apps/dashboard/src/lib/admin/{api,schemas}.ts`,
`apps/api/src/modules/admin/admin-metrics.{controller,service}.ts`, `admin.dto.ts`,
`apps/api/src/modules/users/prisma-users.repository.ts`,
`apps/api/src/modules/returns/returns.controller.ts`,
`apps/api/src/modules/email/{email-admin.service.ts,webhook/resend-webhook.schemas.ts}`,
`libs/db/prisma/schema.prisma`.

---

## 7. Homepage products section headline

**Request:** delete "Los compuestos que piden los investigadores." and replace with
"NUESTROS COMPUESTOS DESTACADO[S]".

**Status: ✅ Done, grammar corrected.** Implemented as `bestSellersTitle`/`bestSellersTitleEm`
= "Nuestros compuestos" / "destacados." (renders "Nuestros compuestos **destacados.**",
matching the site's existing two-part heading convention with an accent-colored second
half). Used the grammatically-agreeing plural "destacados" per the note below — flag if the
client actually wants the literal singular typed text.

`page.tsx` ~288–314, `bestSellersEyebrow` = "Más vendidos" / `bestSellersTitle` = "Los
compuestos que" / `bestSellersTitleEm` = "piden los investigadores." Replace the title/em
pair with the new headline.

❓ **The client's typed text, "NUESTROS COMPUESTOS DESTACADO," is very likely missing a
final S** — "DESTACADOS" agrees in gender/number with plural "COMPUESTOS"; "DESTACADO"
singular reads as a typo in Spanish. Confirm before shipping (see §13). Also unclear
whether the small "MÁS VENDIDOS" eyebrow above it should stay (it's a factual best-sellers
claim, per the code's `sort: "best_selling"`) or be removed too — the request only names
"this headline."

**Files:** `apps/storefront/src/app/[locale]/page.tsx`, `messages/{es,en}.json`.

---

## 8. "Insumos" → "Compuestos" sitewide

**Request:** replace every occurrence of "insumos" with "compuestos".

**Status: ✅ Done.** Both the ES line and, for consistency, the EN equivalent
("verified inputs." → "verified compounds.") were updated — trivially small despite the
"sitewide" framing.

Exhaustive case-insensitive grep (including the singular "insumo") across the **entire
monorepo** — `apps/storefront`, `apps/dashboard`, `apps/api`, `libs/**`, `docs/**`, both
e2e suites — found **exactly one occurrence in real source, anywhere:**

```
apps/storefront/messages/es.json:227   "ctaHeadingEm": "insumos verificados.",
```

This is the emphasized half of the dark bottom-of-page CTA banner's headline (rendered at
`page.tsx:511` as "Tu investigación merece **insumos verificados.**"). No category, no nav
label, no dashboard string uses the word. The English file already says "inputs" (not
"insumos"), so `en.json` needs no change for the letter of this request — though for
consistency with "compuestos" used elsewhere in the same CTA's body copy, `en.json`'s
`"verified inputs."` should probably become `"verified compounds."` too.

**Required change:** `apps/storefront/messages/es.json:227` →
`"compuestos verificados."` (and, for consistency, the `en.json` equivalent).

**Note:** a prior production build's static output (`apps/storefront/.next/**`) has ~64
baked-in copies of the old string — no direct edit needed, but per this repo's own
production-build note, `.next` must be cleared before the next deploy build or the old copy
keeps being served from cache.

**Files:** `apps/storefront/messages/{es,en}.json`.

---

## 9. Banner photo swap + new headline

**Request:** replace the current product-banner photo with a new one (5 vials + opened
box, supplied by the client), with new headline text above it: "TODOS LOS PÉPTIDOS. TODOS
LOS COMPUESTOS. ANALIZADOS CADA MES" in dark blue.

**Status: ❓ Open question — this item conflicts with items 3–4 on the same element and needs resolving before implementation (see §13).**

The image currently at `apps/storefront/public/hero-image.png` (confirmed by opening the
file) shows one opened box + one "RETA 15MG" vial — this **is** the hero photo referenced
in items 1–4 above (`page.tsx` hero block), overlaid with the `heroTagStrong`/`heroTag`
badge pair ("ENVÍO EN 24-48H" / "ENVÍO EXPRÉS, CON SEGUIMIENTO"). It has been set exactly
once (commit `1720cd4`) and never swapped since.

Items 3–4 already specify keeping `heroTag` ("ENVÍO EXPRÉS, CON SEGUIMIENTO") as a small
badge on this same image, after deleting only `heroTagStrong`. Item 9 separately asks for
a large new headline ("TODOS LOS PÉPTIDOS...") to appear "arriba" (above) this same photo.
These can't both be the final state of the same small badge overlay — item 9's ask reads
like a large heading, not a badge. **Needs client confirmation of which is correct: does
the new large headline replace the small badge pair, sit above the whole hero block as new
markup, or is this actually describing a different, second banner elsewhere on the page?**

**Also flag:** per this project's own deployment notes, a `git push` here does not
currently trigger a production deploy (`autoDeploy` is inert, no webhook configured) — the
live site the client screenshotted may not match this repo's current `HEAD` exactly. Worth
a quick check before assuming the discrepancy above is a code gap rather than a stale
deploy.

**Once the above is resolved:** swap the image asset (a new file under `public/`), replace
the `hero__tag` markup with the confirmed final layout, use `var(--accent-ink)` (`#2326c0`,
the existing design token for dark blue — never a raw hex) for the new headline color per
this project's design-token rule, and add new i18n keys (`es.json`/`en.json`) plus an
updated `heroImageAlt` for accessibility.

**Files:** `apps/storefront/src/app/[locale]/page.tsx`,
`apps/storefront/public/hero-image.png` (replacement asset — not yet supplied at
implementation-quality resolution; the PDF page 6 shows the target photo but a PDF-embedded
image is compressed, so request the original file rather than extracting it),
`apps/storefront/messages/{es,en}.json`.

---

## 10. Footer, Telegram community, payment icons, 7 categories, full menu, legal pages

**Request:** rebuild the footer to match optima-labs.eu's layout (newsletter bar, 4-column
layout, Telegram callout + icon, payment-icon bar); add the Telegram link
(`https://t.me/nexumlabsgroup`); create 7 named product categories; match the full nav
menu; copy all legal/policy pages from optima-labs.eu, swapping "Optima Labs" →
"Nexum Labs" and setting the contact email to `nexumlabs.contacto@gmail.com`.

**Status: ❌ Missing (footer layout, categories, several legal pages) / 🟡 Partial (some legal pages exist under different structure).** This is the largest single-page rebuild in the whole request.

**10a. Footer layout — ❌ full rebuild.** Current `apps/storefront/src/components/footer.tsx`
is a single dark bar with a **5-column** grid (brand+blurb, Productos, Empresa, Cuenta,
Afiliados, Legal) — not the requested 4-column (brand / Comercio / Categorías / Ayuda y
Sociedad). Confirmed **zero** existing: newsletter signup, social icons, Telegram callout
box, a "CATEGORÍAS" column, or a "Pago seguro" payment-icon bar (grepped
`newsletter|telegram|tiktok|iDEAL|Klarna|Mastercard|Bancontact|Apple Pay|Visa` — no hits
anywhere in storefront source). The one thing that **must survive** any rebuild: the
`data-testid="compliance-disclaimer"` paragraph (EU food-supplement disclaimer) — this is
structurally required on every page per this project's compliance rule and currently lives
inside the footer.

**10b. Telegram link — ❌ missing entirely.** Zero occurrences of "telegram" anywhere in the
repo. Needs the icon + link (`https://t.me/nexumlabsgroup`) added as new markup.

**10c. 7 product categories — ❌ none exist.** Currently seeded (`apps/api/src/seed/seed.ts`,
`CATEGORIES` const): `recovery` (Recuperación), `performance` (Rendimiento), `essentials`
(Esenciales), `bundles` (Packs) — 4 categories, none matching the requested set. The 7
requested — **Metabólico, Ciencia de la piel, Nootrópicos, Longevidad, Miociencia,
Investigación de tejidos, Suministros** — would all be new rows. ❓ **There is no admin UI
for category CRUD anywhere** — the only admin category endpoint (`PUT
/v1/admin/products/:id/categories`) *assigns* existing categories to a product, it does not
*create* new ones. The only current path to create categories is editing the seed script's
`CATEGORIES` array and re-running it, or a one-off script. **Decide: is a one-time seed
edit sufficient, or does the client want an ongoing admin UI to manage categories going
forward?** (see §13)

**10d. Full nav (Comercio / Categorías / Calculadoras / Análisis) — ❌ mostly missing.**
Current primary nav has only 4 items: Productos, Packs, FAQ, Contacto. No "Categorías" page
(filtering today is query-string pills inside `/products`, not a page), no "Calculadoras"
page/route, no "Análisis de laboratorio" page — matching the reference nav means building
new routes, not just editing footer links.

**10e. Legal/policy pages — 🟡 Partial, real gaps.** Existing: `privacy` (folds cookies in
as one section, not standalone), `terms`, `shipping-returns` (one page serving both
"shipping" and "returns" footer links — no separate `/returns` route), `faq`, `contact`.
**Missing entirely:** standalone cookies policy, standalone returns policy, "Sobre
nosotros" / About page, Blog, "Análisis y COA" page. Every existing legal page currently
says "NexumLabs" (one word, no space) — the client's instruction ("cambiando Optima Labs
por Nexum Labs") implies two words; ❓ **decide which spelling is canonical before doing a
find-and-replace pass** (see §13), since one-word "NexumLabs" is the sitewide convention
today (logo alt text, `<title>`s, footer rights line, every legal page body).

**10f. Contact email — 🟡 Partial, a real architectural wrinkle.** There is no dedicated
"contact email" field anywhere; the destination for the contact form (and the **From**
address for literally every transactional email — order confirmations, password resets,
everything) is one config value, `EMAIL_FROM` (currently the placeholder
`no-reply@example.com`). ❓ **Setting this single variable to a `gmail.com` address routes
all system email through it and has real deliverability implications (SPF/DKIM) that the
current Resend-based email transport doesn't account for.** Recommend introducing a
separate `CONTACT_TO_EMAIL`/support-inbox field distinct from the system's From address,
rather than repointing `EMAIL_FROM` itself (see §13).

**Files:** `apps/storefront/src/components/footer.tsx`, `footer.test.tsx`,
`apps/storefront/src/components/header.tsx`, `apps/storefront/src/i18n/navigation.ts`,
`apps/storefront/src/app/globals.css`, `apps/storefront/messages/{es,en}.json`,
`libs/db/prisma/schema.prisma` (`Category`), `apps/api/src/seed/seed.ts`,
`apps/api/src/modules/categories/categories.controller.ts`,
`apps/api/src/modules/catalog/{admin-products.controller.ts,products.service.ts}`,
`apps/storefront/src/app/[locale]/{privacy,terms,shipping-returns,faq,contact}/page.tsx`,
`apps/storefront/src/components/contact-form.tsx`,
`apps/api/src/modules/contact/contact.service.ts`, `libs/config/src/schema.ts`,
`.env.example`.

### Phase 2 progress — what actually shipped vs. what's still deliberately deferred

**Shipped, tested, visually verified:**
- Footer rebuilt to a 5-column layout (brand / Comercio / Categorías / Ayuda y comunidad /
  Legal — one more column than the reference's 4, to avoid deleting the existing, working
  "Mi cuenta"/"Pedidos"/"Hazte afiliado" links or burying Términos/Privacidad, which the
  compliance rule requires stay reachable).
- Telegram callout box + icon + `https://t.me/nexumlabsgroup` link, plus a small social-icon
  row (Telegram, TikTok, Contact).
- "Pago seguro" bar with the exact copy from the reference screenshot and six payment-method
  badges — **text labels, not the real brand SVG logos** (Visa/Mastercard/Klarna/etc. are
  trademarked marks; fabricating lookalike logos from a text description is worse than
  labelling honestly. Swap `PAYMENT_METHODS` in `footer.tsx` for real `<Image>`s once proper
  brand assets are sourced).
- Footer now renders a real "Categorías" column, sourced live from `GET /v1/categories`
  (reusing the same call the homepage already makes) rather than hardcoded — it already
  excludes `bundles`, which keeps its own dedicated link elsewhere so it isn't listed twice.
- 7 new categories (Metabólico, Ciencia de la piel, Nootrópicos, Longevidad, Miociencia,
  Investigación de tejidos, Suministros) added to `apps/api/src/seed/seed-taxonomy.ts` —
  extracted into its own side-effect-free module specifically so a NEW script,
  `apps/api/src/seed/seed-categories.ts` (`pnpm nx run api:seed-categories`), can upsert
  just these 7 rows against a database that already has real orders and products, without
  going anywhere near `seed.ts`'s known admin password or fixture-product writes.
  ❗ **`seed.ts` itself runs its ENTIRE seed unconditionally on import — there is no
  `require.main` guard — and its "refuses to run in production" check is a `NODE_ENV`
  comparison that this deployment's production API will never trip, since it deliberately
  runs with `NODE_ENV=development`. Never invoke `seed.ts` (or anything that imports it)
  against the live database — use `seed-categories.ts` for the taxonomy, and nothing else,
  until a real production-safe seeding story exists.**
- Contact email decoupled: new `CONTACT_INBOX_EMAIL` config var (optional, falls back to
  `EMAIL_FROM`), wired into `ContactService`, documented in `.env.example` with
  `nexumlabs.contacto@gmail.com` as the commented-out example value — left commented so
  activating a real production address is a deliberate act in the real environment, not an
  accidental default shipped in a template file.

**Deliberately NOT built, because it would mean fabricating content or a non-functional
UI rather than executing a real requirement:**
- The reference's "MANTÉNGASE INFORMADO" newsletter signup bar — building it honestly
  needs an actual email-capture endpoint (with consent/double opt-in for GDPR), which does
  not exist anywhere in this codebase. A form that submits nowhere is worse than no form.
- Nav links / footer entries for **Calculadoras**, **Análisis de laboratorio**, **Sobre
  nosotros**, and **Blog** — none of these pages exist, and the client's instruction to
  "copy Optima Labs' pages" for legal content is exactly the kind of decision that needs a
  quick check before executing: copying a competitor's specific legal/policy wording
  verbatim (return windows, data-handling claims, certifications) risks stating things
  about Nexum Labs' actual business practices that aren't true, which is a compliance
  problem, not just a copy-paste job. **Recommend:** either the client supplies the actual
  text for these pages, or explicitly confirms sourcing Optima Labs' text as a drafting
  reference to be reviewed before publishing — not copied straight to production.
- A standalone cookies policy page and a standalone returns policy page (currently folded
  into `privacy` and `shipping-returns` respectively) — same reasoning: new legal copy
  needs the client's sign-off on its accuracy, not an AI's best guess at policy language.

---

## 11. Product page — variant selector, volume pricing, "stock up and save," add-ons

**Request (multi-part):** size/variant selector with a per-variant image; volume-discount
pricing; above it, an "ABASTECERSE Y AHORRAR: toque para agregar" tile section with the
best-value (most-vials) option selected by default and labelled "LA MEJOR RELACIÓN
CALIDAD-PRECIO"; then optional add-ons — bacteriostatic water (3ml free & default, 10ml
€6.45), alcohol wipes, and syringes — identical across every product.

**Status: 🟡 Substantially partial.** Five recent commits (`ab6ade7`…`15ca33d`) already
built a real "one buy column" with a variant picker, a tier table, and an add-ons field —
this is not a from-scratch build, but it doesn't match several specifics below.

**11a. Per-variant images in the selector — ✅ Done, no change needed.** The size picker
(`product-purchase-panel.tsx:162-215`) already renders each option as a pill with a small
28×28px thumbnail, label, and price — it's not text-only. The large hero photo deliberately
does NOT swap when a different size is picked (`product-hero-image.tsx:6-22`: "IT USED TO
FOLLOW THE SELECTED VARIANT, and that was a deliberate decision reversed deliberately,"
guarded by a named test). **Resolved per §13.8: the client confirmed keeping this
behavior** — the existing thumbnail satisfies "each variant with its own image," and the
tested hero-image decision stands unchanged.

**11b. Volume-tier pricing — ✅ Done.** Rebuilt as `price-tier-picker.tsx`. Tiers
are correctly modeled (`{minQuantity, unitPriceGross}`), and the resolver used to quote a
price is the same one used to charge it, so there's no drift risk. But the current UI
(`price-tier-table.tsx`) is a plain, non-interactive HTML `<table>` — rows aren't
clickable, quantity only changes via a separate stepper. The best-value row gets a small
inline "Mejor precio" pill inside the table, not a badge above a tile.

**11c. "ABASTECERSE Y AHORRAR" tiles + best-value default — ✅ Done.** No such heading
exists anywhere in messages. More importantly, **the default selected quantity is
hardcoded to `1`** (`product-purchase-panel.tsx:76`, `useState(1)`) — i.e., the *smallest*
tier, not the highest-quantity/best-value one the client wants pre-selected. No "LA MEJOR
RELACIÓN CALIDAD-PRECIO" label exists anywhere (only the differently-worded, differently-
placed "Mejor precio"). Concrete gaps: (1) new heading copy; (2) convert the table to
clickable tiles that set quantity on click; (3) change the initial-quantity logic to select
the highest `minQuantity` tier, not `1`; (4) add the "mejor relación calidad-precio" badge
above that tile specifically; (5) add a green "Ahorra un X%" badge + struck-through
original price per tile (today's saving text is plain grey, not a badge).

**11d. Add-ons (water/wipes/syringes) — ✅ Done.** The mechanism is fully wired
end-to-end and is genuinely good: an add-on is just a `listed: false` product;
checkboxes/radio groups (with an explicit "No, gracias" option) render correctly; two
admin-style actions already exist to attach an add-on to every product —
`offerOnNewProducts` (future products) and a new `seedAddOnAttachments()` step mirroring
`offerEverywhere` (back-attach to every existing seeded product). **Below, "no add-on
products actually exist in the catalog" described the state BEFORE this pass** — "agua
bacteriostática" and "jeringas" exist only as **test fixtures**, and **"toallitas con
alcohol" (wipes) doesn't exist anywhere in the codebase at all**, not even as a fixture.
The seed script seeds zero add-ons. ❓ **Price discrepancy to flag:** the only price
evidence for the 10ml water variant anywhere in the repo is a doc comment + test fixture
using **845 (€8.45)**, not the client's requested **€6.45** — this isn't a live database
value to "correct," it's the number that was used as an example when the feature was built
and needs to be entered correctly (as 645 minor units) when an admin actually creates this
product. Required: create the three real add-on products (water 3ml=€0 default-selected,
water 10ml=€6.45, wipes, syringes), tick `offerOnNewProducts` on each, and run
`offerEverywhere` once for retroactive coverage — this is admin data entry, not a code
change, once the mechanism gaps above (11a–c) are addressed.

**Files:** `apps/storefront/src/components/{product-purchase-panel,price-tier-table,
product-add-ons-field,product-hero-image}.tsx`, `apps/storefront/src/lib/catalog/{view,add-ons}.ts`,
`libs/contracts/src/lib/catalog.ts`, `apps/api/src/modules/catalog/products.service.ts`,
`apps/api/src/seed/seed.ts`, `apps/dashboard/src/components/admin/{product-form,add-on-picker}.tsx`,
`apps/storefront/messages/{es,en}.json`.

---

## 12. Shipping table, per-product COA PDF, related products, sitewide quick-add

**Request (multi-part):** a spec table below the buy box stating the item "se envía el
siguiente día hábil," with an admin-controlled, per-product optional Certificate-of-
Analysis PDF upload; related products below that; and, sitewide, an "add to cart" +
"express checkout" affordance on every product listing (not just the PDP) that lets a
shopper pick quantity and go straight to checkout without logging in.

**Status: split across four independently-shippable pieces.**

**12a. Shipping spec table + dispatch copy — ✅ Done** (COA link wired but dark until
Phase 5 ships a real `coaUrl`). Before this pass, the product page only showed
only a thin "reassurance row" (purity % + a static "batch-tested" claim) — no spec table,
and "ships the next business day" phrasing doesn't exist on the PDP anywhere (24-48h copy
exists elsewhere, homepage/FAQ/checkout, never phrased this way, never on the product
page). Needs new UI + new copy.

**12b. Per-product optional COA PDF — ✅ Done.** `Batch.coaObjectKey` (nullable S3 key) already existed in the Prisma schema and was
*already* optional-per-batch by design — good alignment with "only some products, admin's
choice." But the whole chain above it is a stub: `BatchesModule` is one of this project's
documented empty `@Module({})` placeholders (no controller, no service, no upload
endpoint); the public API mapper **hardcodes `coaUrl: null` unconditionally** (with a
comment explaining it deliberately never leaks a raw S3 key); and there is no admin UI
field to upload one. This needs: a real `BatchesModule` (create/update a batch, S3 signed
upload mirroring the existing media-upload pattern), the mapper generating a real signed
URL when `coaObjectKey` is set, an admin UI upload control, and a "Ver certificado de
análisis" link on the PDP shown only when a URL exists.

**12c. Related products section — ✅ Done.** Before this pass, the PDP rendered nothing after the
long-form description — no `ProductGrid`, no carousel, nothing. Needs: a decision on
selection logic (same category? curated? best-sellers? — nothing in the API currently
exposes a "related" relation), a server-side fetch in `page.tsx`, and reuse of the existing
`ProductGrid`/`BestSellersCarousel` components (per this project's "reuse before creating"
convention) rather than a new one.

**12d. Sitewide quick-add + guest express checkout — ✅ Done.** The hard part already worked.
- **Guest/no-login checkout already works today, fully.** No auth gate exists anywhere in
  the cart or checkout path — cart is entirely token-based (`x-cart-token` header, no
  session), `/checkout` renders unconditionally with no viewer check, and the API's
  checkout endpoint is explicitly `@Public()` with a comment stating "a guest must be able
  to" checkout. **Nothing needs to change here.**
- **Quantity/variant selection directly from a listing card is missing.** `ProductCard` (used
  in the catalog grid) has zero add-to-cart affordance — it's a pure link-wrapped image
  card, no button, no `useCart` at all. The homepage's `BestSellersCarousel` and `VialRail`
  are the same: view-only. The only add-to-cart control anywhere is inside
  `ProductPurchasePanel`, PDP-only. The data needed (variants, tiers, inventory) is already
  on every listing card's product object — this is a UI/interaction gap, not a data gap.
- **Auto-redirect straight to checkout after adding does not exist anywhere, including on
  the PDP today.** Adding to cart currently only flips a button's own label for 2 seconds
  and updates the header's item count — it does not open the cart drawer or navigate
  anywhere. Building the client's ask means, after a successful add from a listing card,
  navigating to `/checkout` (via the project's `@/i18n/navigation` wrapper, not
  `next/navigation`). Note that "straight to checkout" in this codebase today means
  "straight to the checkout *form*" (email/address/shipping-method entry), not straight to
  payment — there is no zero-field "buy now" endpoint.

**Files:** `apps/storefront/src/app/[locale]/products/[slug]/page.tsx`,
`apps/storefront/src/components/{product-card,product-grid,product-purchase-panel,
cart-provider,cart-drawer,header}.tsx`, `apps/storefront/src/lib/api/{cart,checkout}.ts`,
`libs/db/prisma/schema.prisma` (`Batch`), `apps/api/src/modules/batches/batches.module.ts`,
`apps/api/src/modules/catalog/product.mapper.ts`,
`apps/dashboard/src/components/admin/product-form.tsx`.

---

## 13. Open questions requiring a client decision before implementation

Consolidated from every ❓ above — these are genuine ambiguities or conflicts, not
placeholders:

1. ~~**Free-shipping threshold (§1)**~~ **Resolved by the client: copy only.** The
   announcement bar's €250 claim stays aspirational; no checkout logic change.
2. ~~**"Small text" target (§3–5)**~~ **Resolved by the client: the whole site.** `.eyebrow`
   was the correct, cascading target — confirmed after the fact, and a second, separate
   eyebrow-styled badge (`.cta-final__eyebrow`, on the closing CTA) that the original fix
   had missed was found and brought into line with it.
3. **Hero banner conflict (§9):** does the new "TODOS LOS PÉPTIDOS..." headline replace the
   small `heroTag` badge established in §3–4, sit as new markup above the whole hero, or
   refer to a different section entirely? Also worth a quick check that the live site
   actually reflects this repo's `HEAD` before assuming a code gap (this repo's own
   deployment notes say a `git push` here does not currently trigger a deploy).
4. **Grammar (§7):** confirm "NUESTROS COMPUESTOS DESTACADO" should be "DESTACADOS" (plural
   agreement) before shipping a visible typo. **Resolved:** implemented as "destacados"
   (plural). Flag if the literal singular was actually wanted.
5. ~~**Category management (§10c)**~~ **Resolved by the client: one-time seed-script edit.**
   Implemented as `apps/api/src/seed/seed-categories.ts`, a standalone, production-safe
   script — see the Phase 2 progress note under §10.
6. ~~**Brand spelling (§10e)**~~ **Resolved by the client: "NexumLabs" (one word), the
   existing sitewide convention.** No find-and-replace was needed since nothing was changed
   away from it.
7. ~~**Contact email routing (§10f)**~~ **Resolved by the client: separate contact address.**
   Implemented as the new `CONTACT_INBOX_EMAIL` config var — see §10's progress note.
8. ~~**Hero-image variant swap (§11a)**~~ **Resolved by the client: keep current behavior.**
   The large product photo will NOT swap per variant; the existing tested decision stands
   and item 11a in this spec should be read as "already satisfied by the existing thumbnail
   in the variant picker," not as an open item.
9. ~~**Email metrics scope (§6)**~~ **Resolved by the client: delivery status only, no
   opens/clicks.** Matches what shipped (`emailDeliverySummary` — sent/delivered/bounced/
   complained, grouped by status); no further schema or webhook work needed for this item.
10. ~~**Admin traffic analytics scope and budget (§6)**~~ **Resolved by the client: yes,
    scope and quote it as a separate project.** Traffic-source attribution, live visitor
    count and traffic geography remain **entirely unimplemented** — this decision is about
    how to proceed (separately, with its own scope/budget/timeline), not a decision to build
    it now. See §6's closing note for what standing it up actually requires.

---

## 14. Suggested phasing

Not a commitment, just a grouping by cost/risk to help sequence approval and work:

- **Phase 1 — copy & CSS only, no logic changes, resolves items 1 (minus threshold
  question), 3, 4 (pending §13.2), 5, 7 (pending §13.4), 8, and the wordmark/badge parts of
  2.** Lowest risk, fastest to ship, mostly `messages/{es,en}.json` edits.
- **Phase 2 — footer rebuild + categories + legal pages (item 10).** Larger but
  self-contained; blocked only on §13.5–7.
- **Phase 3 — product page buy-column refinements (item 11) + shipping table/related
  products (12a, 12c).** Builds on existing infrastructure; blocked on §13.8 for the
  hero-image question.
- **Phase 4 — sitewide quick-add (12d).** The hard prerequisite (guest checkout) is already
  done; this is scoped UI work once Phase 3's picker patterns are settled.
- **Phase 5 — COA PDF pipeline (12b).** Independent, self-contained backend + admin feature;
  can run in parallel with any other phase.
- **Phase 6 — admin analytics (item 6).** Split per §6's tiers: date-range picker and the
  low-risk backend aggregates (repeat-rate, returns, email log) are near-term; daily
  charts need a new endpoint + chart library; traffic source/live visitors/geography are a
  separate infrastructure project and should be scoped on their own timeline, ideally
  coordinated with the parallel `dashboard-redesign-prompt.txt` initiative rather than
  built twice.
