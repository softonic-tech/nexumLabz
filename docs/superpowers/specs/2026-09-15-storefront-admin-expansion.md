# Storefront + admin expansion request — spec

**Status:** 2026-09-15. **Current, not historical** — same carve-out as the other
non-historical files in `docs/superpowers/**`.

**Progress: 📋 Not started — spec only, awaiting decisions.**

**Source:** client request PDF (`Documento sin título (6).pdf`, 5 pages, Spanish, supplied
2026-09-15), 17 numbered items plus two reference screenshots (a checkout confirmation
panel, and product cards from what looks like a competitor/reference site).

**Read this first.** Before scoping this as "17 new features," a large fraction of it turned
out to be one of three things instead:

1. **Already live in production today** — related products, the COA display chain, the
   sitewide quick-add button. Go look before building.
2. **Already built in this branch but never deployed/run against production** — the 7
   product categories exist as code (`seed-categories.ts`) but production still serves the
   old 4-category set. This is a 10-minute fix, not a feature.
3. **A question this client already answered, in the opposite direction, three days ago** —
   most importantly: the 2026-09-12 spec explicitly asked "does the client want an ongoing
   category admin UI?" and recorded **"Resolved by the client: one-time seed-script edit is
   sufficient."** Item 6 of this new PDF asks for exactly that admin UI. Same pattern for
   the admin analytics dashboard: the 2026-09-12 spec's §13.10 already recorded **"Resolved
   by the client: yes, [traffic/live-visitor/geo analytics] is a separate project"** — item 4
   here reads as the same ask again. Neither of these is a problem, people re-ask things —
   but building straight from the new PDF without surfacing this would silently reverse two
   decisions the client already made.

None of the 17 items is refused below. This spec's job is to make sure whatever gets built
next is built once, against an accurate picture of what's already there.

---

## At a glance

| # | Item | State | Size |
|---|---|---|---|
| 1 | Packs of 3–6 products | Does not exist; a same-named category is a decoy, not the feature | **Large** |
| 2 | Maintenance mode | Does not exist | **Medium** |
| 3 | Search (magnifying glass) | Backend already supports it end to end; only the UI is missing | **Small** |
| 4 | Admin analytics: sales/visitors/traffic | Sales half already shipped 2026-09-12; visitor/traffic half already deferred as "a separate project" by the client | Small (sales) / **Large** (visitors, if first-party) |
| 5 | Affiliate sign-up form | A placeholder page already exists and says so in its own code comment; no backend | **Small–Medium** |
| 6 | Categories inside the admin panel | Client already said no to this on 2026-09-12 — confirm before reopening | **Medium** |
| 7 | The 7 named categories | **Already coded, not deployed.** Production still shows the old 4 | **Trivial** (run a script) |
| 8 | Manual product display order | No ordering field exists on `Product` at all | **Small–Medium** |
| 9 | Per-product COA upload | **Already live** end-to-end except the admin upload button | **Small** |
| 10 | "Related compounds" below description | **Already live in production** | **None — verify only** |
| 11 | Hero photo + headline restyle | Simple asset/copy/CSS change | **Small** |
| 12 | Checkout confirmation checkboxes | One checkbox exists today; the new ask conflicts with the site's own 2-day-old 18+ age gate (asks for 21) | **Small–Medium** (blocked on the age decision) |
| 13 | Shipping options (pickup point + Express) | Current site rates don't match what's in this repo at all — production has drifted | **Small** (if no real carrier integration) / **Large** (if it does) |
| 14 | Affiliate admin panel (view/assign/stats) | Rides entirely on the existing, tested discount/coupon system | **Small–Medium** |
| 15 | Blog/CMS for SEO | Entirely new subsystem | **Large** |
| 16 | Quick-add button style + "verified" badge | Button and badge both already exist elsewhere; this is a styling/consistency pass | **Small** |
| 17 | Real payment-method logos | Already attempted once, deliberately shipped as text pending real logo files from the client | **Small — waiting on assets** |

---

## 1. Packs of 3 to 6 products

**Request:** *"opcion de crear packs de 3 a 6 productos"*

**Current state — decoy exists, real feature doesn't.** There's already a `bundles`
category and a `/bundles` storefront page, but it's not a bundle mechanism at all: an
admin creates one ordinary product with one variant and one hand-typed price, tags it
"bundles," and the page renders it like any other product. There is no structural link to
the 3–6 component products it's supposed to represent — no shared component list, no
combined stock, nothing. If a "3-pack" sells out, nothing stops it from still showing in
stock, because nothing connects it to the real inventory of the products inside it.

**Why this is the biggest item on the list.** The whole platform is built around one
invariant: a cart line is one product variant, at one price, with one stock count. Every
layer enforces it — the cart, checkout, inventory reservation, even the constraint that
lets exactly one row exist per (cart, variant) pair. A real bundle of 3–6 *distinct*
products breaks that invariant everywhere at once, not in one place: the cart has to hold
a group of lines instead of one line, checkout has to reserve stock for every component
(with the "roll back everything if any one component fails" safety the system already
does for ordinary carts, just nested one level deeper), and the money has to be split
across components so tax stays correct per product. The one piece of good news: the
payment provider (Whop) never sees line items today, only one total — so nothing changes
on that side.

**What's reusable:** the admin's existing multi-select picker for choosing add-on products
is a close structural match for "pick 3–6 products for a pack" and could be adapted rather
than built from scratch.

**Decisions needed before any code:**
- Is the pack price flat (admin types it) or computed from the component prices minus a
  discount, the same way the recent stack-discount feature computes its schedule?
- Does the admin pin one specific size/variant per component product, or does the shopper
  choose?
- Strict per-component stock checks (correct, more work) or a separate pack-level stock
  count (what today's decoy does — and reintroduces the oversell risk)?
- Does a pack purchase appear on the order as one line or as its components broken out
  (this affects tax reporting, refunds, and whether a customer can return one item from a
  pack)?

---

## 2. Maintenance mode

**Request:** *"opcion de poner la web en mantenimiento, no vista al publico"*

**Current state: nothing exists.** No feature flag, no maintenance concept, anywhere.

**The one real design decision:** this has to be toggleable by an admin **without a
redeploy** to be useful — and this deployment's own operational quirk (a code push does
not automatically deploy) makes that doubly true. That rules out an environment-variable
flag (the pattern this codebase already uses for one operational switch,
`PAYMENTS_ENABLED`) and means the flag has to live in the database and be read at request
time by the storefront, not at boot time.

**The good news:** letting staff/admins keep browsing while everyone else sees the
maintenance page is nearly free — the session cookie already carries a role, and there's
already a helper (`isPrivileged`) built exactly for "let middleware decide without a
network round trip." The only thing missing is that today's storefront middleware doesn't
read the session cookie at all; it would need to start.

**Decisions needed:**
- Where does the flag live, and how does the storefront middleware learn about it without
  adding real latency to every request?
- Whole site, or does checkout/an in-progress order stay reachable?
- What happens if the API is down when middleware checks — fail open (site stays up,
  maintenance flag effectively ignored) or fail closed (site goes down if the flag can't
  be checked)?
- 503 (correct for search engines: "this is temporary, don't drop us from the index") or a
  plain redirect?

---

## 3. Search

**Request:** *"poner la opcion de buscar, la lupa"*

**Current state: this is the cheapest item on the list.** The backend already does
exactly this — product name, short description, full description, and SKU, searched
across **both languages at once** (so a Spanish visitor typing an English product name
still finds it), safely escaped, already accepted by the API's request schema. The
storefront's own API client already forwards a search parameter. None of that needs to
change.

**What's actually missing is only the UI:** no magnifying-glass icon, no search input,
anywhere in the header or the catalog page. Building this is: a search icon in the
header that sends the shopper to the products page with a `?q=` parameter (reusing the
exact pattern the category filter already uses), the products page reading that parameter
into its initial catalog fetch, and new translated copy (label, placeholder, "no results
for '...'").

**Decisions needed (product, not technical):**
- A header icon that navigates to a results page (cheapest), or a live typeahead dropdown
  (more polish, more work)?
- Should SKU matching be exposed in a public search (useful for a repeat customer who
  remembers a code, but a slightly unusual thing to type-ahead on)?

---

## 4. Admin analytics dashboard

**Request:** *"panel de control interior de la web con estadística de ventas diarias, y
poder seleccionar intervalo de fechas exactas, visitantes activos en la web online,
fuentes de trafico, etc… poder ver todas las metricas"*

**This is a re-ask of an item from the 2026-09-12 spec, and it split into the same two
halves then as now.**

**Sales stats with an exact date range — already shipped.** Daily revenue grouped by day,
an admin-choosable date range (currently a 7/30/90-day quick-picker, but the underlying
API already accepts *any* exact `from`/`to` date), best sellers, repeat-customer rate,
return-request breakdown, and email delivery status are all live on the current admin
overview page, backed by tested endpoints. The only real gap versus this new request is
cosmetic: the admin page's date control is three preset buttons, not a calendar picker for
an arbitrary exact range — a small, self-contained UI addition since the API already
accepts arbitrary dates.

**Visitors + traffic sources — already discussed with the client, and deliberately
deferred as its own project.** "Active visitors right now" and "where did this traffic
come from" are not sales queries — nothing in the platform captures a pageview, a
referrer, or an anonymous visitor session today, not even partially. Standing this up
first-party means a new tracking endpoint, a new database model, bot filtering, and —
because this business already treats compliance as structural (the age gate, the EU
disclaimer) — a real answer to the consent question a tracking cookie raises that nothing
in the stack currently handles. The pragmatic alternative, flagged in the earlier spec
too, is a cookieless third-party tool (Plausible or self-hosted Umami) embedded in the
admin panel instead of building a pageview pipeline from scratch.

**Decision needed:** confirm the client still wants the visitor/traffic half treated as a
separate, separately-scoped project — that's what they said on 2026-09-12, and this new
request reads as the same ask again. If so, the only new work under *this* item is the
exact-date-range picker on the sales side, which is small.

**One more thing worth knowing about, not part of this spec:** there's an in-progress,
separate dashboard-redesign brief sitting in the repo root
(`dashboard-redesign-prompt.txt`) that independently flags "no chart exists anywhere in
the dashboard" as a problem to fix. That specific complaint is already out of date — a
revenue chart shipped 2026-09-12 — but the broader redesign effort should be coordinated
with, not duplicated by, whatever analytics work happens here.

---

## 5. Affiliate sign-up form

**Request:** *"formulario para partners afiliados: nombre, pais, cuenta red social y
correo"*

**Current state:** there's already a storefront `/affiliate` page — but it's marketing
copy with a call-to-action button, not a form. Its own code comment says plainly that the
platform has no affiliate backend yet, so the button currently sends applicants to the
contact form instead. This is the page to replace, not a new page to build.

**What's needed:** a small new database entity for an affiliate (name, country, social
handle, email — nothing more; this is not a new login/account type), a public submission
endpoint following the same abuse-resistant pattern the site's existing contact form
already uses (rate limiting + captcha), and the real form on the storefront page.

**Decision needed:** should the sign-up form require the same spam protection (captcha)
the contact form does? Recommended yes, since it's a new anonymous write path.

---

## 6. Categories inside the admin panel

**Request:** *"opcion de tener las categorias dentro del panel, categorias de peptidos"*

**This exact question was already asked and answered, the opposite way, three days ago.**
The 2026-09-12 spec raised it explicitly — "is a one-time seed-script edit enough, or does
the client want an ongoing admin screen?" — and recorded the client's answer as
**"one-time seed-script edit is sufficient."** That's what got built: a script an engineer
runs, not a screen an admin opens.

This isn't a criticism of the new request — people's needs change, and "let me manage
categories myself" is a completely reasonable thing to want three days into using a
product. But it should be confirmed as an intentional reversal before building it, not
silently treated as if it were always the plan.

**If confirmed:** this needs more than a dashboard screen. The public API only *reads*
categories today; there's no create/rename/delete endpoint at all, only one that assigns
an *existing* category to a product. And notably — **assigning a category to a product
from the dashboard doesn't currently work at all**: the product-editing form hardcodes an
empty category list on every save, regardless of what an admin might pick, because a
picker was apparently scaffolded but never finished. A categories admin screen is of
limited use if products still can't be put into categories from the same interface.

**Decision needed:** confirm the reversal, and separately confirm whether "categories in
the panel" should also mean finally wiring up per-product category assignment, which
doesn't work today irrespective of this request.

---

## 7. The 7 peptide categories

**Request:** the exact list — Metabólico, Ciencia de la piel, Nootrópicos, Longevidad,
Miociencia, Investigación de tejidos, Suministros.

**Already built. Not deployed.** This is the identical list from the 2026-09-12 request,
already written into the codebase and shipped to this branch as a standalone, safe-to-run
script — deliberately built as its own thing specifically so it could be run against the
live database without going near the rest of the seed data.

**Checked directly against production just now: it has not been run.** The live site
still serves the old four categories (`recovery`, `performance`, `essentials`,
`bundles`). Fixing this is running one already-written, already-safe script — not writing
any new code.

---

## 8. Manual product display order

**Request:** *"opcion dentro del panel para poder ordenar el orden de vista de los
productos en la web"*

**Current state:** the product catalog has no ordering field of its own. There's a
"sort order" concept elsewhere in the schema (for images within one product, for
categories, for a product's position *within one category*), but nothing for the
catalog-wide order shoppers see, and — worth knowing — the per-category one that does
exist is written on every save but never actually used to order anything; that piece has
been dormant since it was built. Today's catalog is always sorted by name, newest, price,
or a legally-defensible "best sellers" ranking; there's no sixth "whatever the admin
picked" mode.

**What's reusable:** the drag-and-drop reordering control already built for a product's
own image gallery is a close match for the interaction — but note it currently only works
while creating a brand-new product; reordering an *existing* product's images was
deliberately left unbuilt because there's no save endpoint for it yet either. The same gap
would need closing here regardless.

**Decisions needed:**
- Global catalog order, or per-category?
- Where does a newly created product land — end of the list, or the front (which would
  mean bumping every other product's position)?
- Does this become a 6th selectable sort option shoppers can still switch away from, or
  does it replace one of the existing defaults on specific pages?

---

## 9. Per-product Certificate of Analysis (COA) upload

**Request:** *"opcion de colocar el certificado de analisis del lote a cada producto,
algunos tienen, otros no, la opcion tengo que poder añadirla"*

**Already live end-to-end, on production, right now — checked directly.** A product's
lab-batch record, the private S3 storage for the PDF, the signed-URL delivery, and the
storefront's "View certificate of analysis" link (shown only when one actually exists) are
all built, tested, and confirmed rendering on the live product page.

**The one missing piece: there's no admin button to upload one.** The whole backend is
sitting there with nothing calling it — no file picker anywhere in the product editor.
This is the smallest real item on the whole list, because it has a near-identical sibling
already built (the product-image upload control) to copy rather than a new pattern to
invent: same presign → upload → attach shape, same admin-only routes, just pointed at a
PDF instead of an image.

**Nothing else needs to change** — no API work, no database work, no storefront work.

---

## 10. "Related compounds" below the description

**Request:** *"debajo de la descripcion que salgan COMPUESTOS RELACIONADOS"*

**Already live in production — checked directly.** Every product page already shows a
"Productos relacionados" section right below the description: four other products from
the same category, automatically, excluding the product itself, degrading to nothing
(rather than an error) when a product has no siblings in its category.

**Nothing to build.** The only real gap is the label: the shipped heading reads "Productos
relacionados," not the literal "COMPUESTOS RELACIONADOS" the client typed — worth a
one-line confirmation on whether that specific wording matters, since it's a copy change,
not a feature request.

---

## 11. Hero photo + headline restyle

**Request:** replace the homepage hero photo (client will supply it separately); change
the text above it to "Todos los péptidos. Analizados cada mes.," left-aligned, small, in
the site's strong-blue accent color — not the large size used today.

**Current state:** a straightforward asset swap for the photo. For the text: today's hero
actually has two different text elements above the photo — a small gray label, and a
large blue headline — and the small-blue-label *style* the client is describing already
exists and is already used on every other section of this same page, just never on the
hero itself.

**One thing worth confirming before writing this:** which of the two existing elements the
client means. Their own sizing cue ("pequeño, no tan grande") points at recoloring the
already-small label rather than shrinking the large headline — but confirm, since either
reading is a five-minute change and it'd be a shame to guess wrong twice.

---

## 12. Checkout confirmation checkboxes

**Request:** five required checkboxes before "Confirma el pedido" — research-use-only,
non-human-consumption, country-compliance responsibility, terms + privacy acceptance, and
**21 years of age or older** — plus an optional newsletter opt-in.

**Current state:** checkout has exactly one checkbox today (general terms acceptance,
linking only to the terms page, not privacy). Research-use-only and non-human-consumption
are already the site's stated position — they're in the footer disclaimer on every page
and in the Terms page — but nothing at checkout currently asks a shopper to actively
affirm them. Turning an existing passive disclaimer into an active, checked confirmation
at the moment of paying is a real and reasonable strengthening, not busywork.

**The age number conflicts with something the site already ships, and this needs a
decision before any copy gets written.** Two days ago, this site shipped a mandatory,
site-wide age gate — the very first thing a visitor sees — that says **18 years or older**,
in three places (the gate itself, its button, and the Terms page). This new request's
checkout confirmation says **21**. This isn't a rounding difference or a copy typo waiting
to be smoothed over — it's two different numbers, both stated precisely, both about to sit
on the same purchase flow one click apart. Worth noting: even the reference site the
age-gate work was modeled on actually uses 21 on its own gate; the 18 that shipped here
came from what the client explicitly typed for that request ("+18años"), not from copying
the reference verbatim.

There are three honest ways to read this, and they lead to different builds:
- **The 18 was simply what the client typed two days ago, and 21 is the number they
  actually meant** — in which case the fix is changing one number in three places, not
  adding a second gate with a different one.
- **Both are deliberate, and mean different things** — an 18+ general site-access
  gate, and a stricter 21+ confirmation specific to the products being purchased. If so,
  the copy needs to say why they differ, or a shopper who was told "18 is fine" at the
  door will read the checkout box as accusing them of lying two minutes later.
- **They're unrelated and nobody has cross-checked them** — plausible, since the two
  requests came from separate PDFs three days apart.

**This should be confirmed with the client before writing final copy** — it's the one
thing in this section that isn't a matter of building faster or slower.

**Smaller, non-blocking items:** the newsletter opt-in checkbox has nowhere to write its
answer to today — checkout doesn't require an account, so there's no user record to attach
consent to, and this needs a small new field end-to-end, not just a checkbox in the UI, if
it's meant to do anything rather than sit there decoratively.

---

## 13. Shipping options — pickup point + Express

**Request:** add a pickup-point option (InPost or SEUR) at €9.99, and an Express option at
€19.95.

**Current state doesn't match what's live — worth flagging on its own.** This repo's
shipping rates for Spain are €4.95 standard, €9.95 express, €2.95 letterbox — no InPost,
no SEUR, and critically, **no "DPD" option either**, despite DPD appearing in the client's
own screenshot of the live checkout. That name isn't anywhere in this codebase's history —
meaning whatever's live in production has drifted from what this repo tracks, most likely
edited directly against the database at some point outside of a deploy. Worth finding out
where DPD actually came from before deciding what "changing" the options even means here —
replacing it, or adding alongside it.

**The one thing that materially changes scope:** does "punto de recogida" need a real
point-selector — the shopper picks a specific InPost locker or SEUR location by address,
which needs those carriers' own APIs and credentials — or is this simply a new flat-rate
shipping line, same shape as the three that already exist, with staff choosing an actual
pickup location manually when they fulfil the order (which is how carrier assignment
already works today)? Everything currently in the codebase points at the second, simpler
reading; nothing suggests the client is expecting a live locker map.

**If it's the simple reading:** this is close to a data change — new/edited shipping-rate
rows, re-seeded — with no code changes needed, since the storefront already renders
whatever options the API returns. **If it's the real integration:** this becomes its own
multi-week project needing carrier credentials from both InPost and SEUR.

**Also note:** there's no admin screen to edit shipping rates today either way — changing
them currently means editing the seed script and re-running it, the same situation as the
categories item above.

---

## 14. Affiliate admin panel — view, assign coupon, track stats

**Request:** *"ver mis afiliados, asignarles un cupon y ver cuantas veces y cuantas
ventas, facturacion llevan cada uno"*

**The hard part is already built.** The coupon system already records, for every order,
exactly which code was used — reliably, inside the same transaction as the order itself.
"How many times has this code been used" and "how many sales did it drive" are already
answerable from existing data with zero schema change; only "how much revenue" needs one
small new calculation (summing order totals for a code's redemptions), not new storage.

**What's genuinely new** is the identity side: nothing in the platform has a concept of a
"partner" or "affiliate" distinct from an ordinary customer today. This should be a small,
lightweight new record (not a login, not a new account type — the request only asks for an
*admin* view, so there's no reason to build affiliate self-service accounts) tied to a
coupon code, plus a simple list-and-assign screen in the dashboard.

**Decisions needed:**
- Can one affiliate hold more than one coupon over time (useful if a code ever needs
  reissuing), or strictly one each?
- If a coupon is later reassigned to a different affiliate, do that affiliate's stats
  retroactively include sales made under the *previous* owner? (There's no snapshot of
  "who owned this code at the time" today — worth deciding whether that matters.)
- Does "veces" mean coupon redemptions (cheap, already tracked) or something looser like
  link clicks that didn't convert (a materially bigger, separate tracking feature) — worth
  noting the existing affiliate marketing page already promises a "30-day cookie" that
  nothing in the platform currently implements, so this ambiguity has already surfaced
  once before.

---

## 15. Blog/CMS for SEO

**Request:** *"un apartado en el panel para publicar blogs para SEO posicionar la web,
como el de optima-labs.eu"* — an admin-authored article system, modeled on the reference
site's magazine-style article cards (category tag, title, excerpt, date).

**Current state: nothing like this exists anywhere.** No content model, no editor, no
public blog route. This is a genuinely new subsystem — the second-largest item on this
whole list, after the bundle feature.

**What's reusable, and it's a real head start:** the rich-text sanitization already built
for product descriptions can be reused as-is for post bodies with zero changes to it. The
sitemap generator already has the exact shape a blog's URLs would need to slot into. The
structured-data component built for product pages is a template, not just an inspiration,
for the equivalent article structured data search engines look for. And the admin CRUD
pattern already used for products is a real template for the editor screen.

**Decisions needed:**
- Does a post need Spanish/English versions like a product does, or is a single-language
  post (with a separate URL per language) more realistic for content marketing — the
  reference site and most SEO blogs tend toward the latter?
- Its own category/tag system, or reuse the product category taxonomy? (Recommend its
  own — conflating "how the shop is organized" with "how content is organized" tends to
  cause problems later.)
- Draft/scheduled/published states, and does a post need an author byline from day one?

---

## 16. Quick-add button style + "verified" badge

**Request:** the quick-add-to-cart control should be a text-labeled, elongated button
along the bottom of each product card, and every card should carry a small "verificado"
badge in the top-left corner.

**Current state: both already exist — just not consistently, on two different
components.** The regular catalog grid's cards have a small circular icon-only add-to-cart
button, top-right, and no badge at all. The homepage's best-sellers section has the exact
"verified" badge being asked for — checked directly on production, it's live there right
now — but that component has no add-to-cart control at all, only a "view details" link.
This is a consistency pass across two existing components, not new functionality.

**One thing worth a quick confirmation:** should the "verificado" badge be shown on every
product unconditionally, the way it works today on the homepage, or should it only appear
on products that actually have a real, uploaded Certificate of Analysis (tying this
directly to item 9 above)? The unconditional version is a smaller change; the conditional
one is more honest about what "verified" means, and the data needed to do it (whether a
product's batch has a COA) is already available on every product card without any API
change.

---

## 17. Real payment-method logos in the footer

**Request:** replace the generic payment-method row in the footer with each method's real
logo image.

**Current state:** already attempted once, three days ago, and deliberately shipped as
plain text — the note left at the time explains why directly: card-network and payment
brand logos are trademarked marks with their own usage guidelines, and fabricating
lookalike logos from a text description was judged worse than labelling them honestly in
text until real assets were available.

**What's needed:** the actual logo files from the client (the same way they're supplying
the new hero photo for item 11), swapped in for the text labels. No code change beyond the
asset swap and a small style adjustment to fit an image instead of a text chip.

---

## Open questions — consolidated

The items below are genuine decisions this spec surfaced, not placeholders:

1. **Checkout age (§12) — 18 or 21?** The single most important open question in this
   whole request; it blocks writing final checkout copy and should be settled first.
2. **Categories admin UI (§6)** — does this reverse the client's own 2026-09-12 decision
   that a one-time seed edit was enough?
3. **Analytics scope (§4)** — confirm the visitor/traffic-source half is still meant as
   its own separate project, as the client already said once.
4. **Shipping rate provenance (§13)** — where did the live "DPD" option actually come
   from, since it isn't anywhere in this repo? And does "pickup point" need a real
   carrier integration or a simple new flat-rate row?
5. **Pack pricing model (§1)** — flat admin-typed price, or computed from components?
6. **Related-products copy (§10)** — does the exact wording "COMPUESTOS RELACIONADOS"
   matter, or is the current "Productos relacionados" fine?
7. **Hero text target (§11)** — which of the two existing hero text elements is the
   client asking to change?
8. **"Verified" badge (§16)** — unconditional on every card, or tied to a real COA?
9. **Product ordering (§8)** — global across the whole catalog, or per category?
10. **Affiliate coupon cardinality (§14)** — one code per affiliate, or several over time?

---

## Suggested phasing

Given the range of sizes here, a single "build all 17" pass would bury a 10-minute fix
(§7) under a multi-week one (§1 or §15). Suggested grouping, cheapest and least ambiguous
first:

**Phase 0 — verification, no code.** Confirm items 9, 10, and 16 already look right on
production (they should, given they're already live) and get the answers to the 10 open
questions above, especially the age-gate conflict, before writing any copy that depends on
them.

**Phase 1 — small, unambiguous, no new subsystems.** §7 (run the seed script), §3
(search UI), §11 (hero swap), §17 (payment logos, once assets arrive), §9 (COA upload
button), §16 (button/badge consistency pass), §4's date-range picker.

**Phase 2 — medium, single-module work.** §2 (maintenance mode), §6 (if confirmed),
§8 (product ordering), §5 + §14 (affiliate form and admin panel — a natural pair, same
underlying data), §13 (if it's the simple shipping-rate reading), §12 (once the age
question is settled).

**Phase 3 — large, new subsystems, scope and sequence separately.** §1 (packs/bundles),
§15 (blog/CMS), and the visitor/traffic half of §4 if the client wants to build it now
rather than keep it deferred.
