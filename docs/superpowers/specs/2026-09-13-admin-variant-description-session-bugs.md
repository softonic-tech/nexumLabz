# Admin/storefront bug report — variant selector, product descriptions, session expiry — spec

**Status:** 2026-09-13. **Current, not historical** — same carve-out as the other
non-historical file in `docs/superpowers/**`
(`2026-09-12-storefront-visual-and-catalog-changes.md`).

**Progress: every item in this document is done.** §1a, §1b, §1c, §1d, both tracks of §2,
and §3 are all implemented, tested, and — everywhere customer- or admin-visible — verified
against a real running app (storefront, dashboard, API and Postgres, and for §3 a real
MinIO-backed media upload too, per §1d). §1d turned out to be the entire
existing-variant-edit save path, not just new-variant photos; §1c, §2 Track B and §3 were
originally open questions, settled in §4 by explicit delegation, then implemented — see each
section for what shipped and how it was verified.

One correction from the original investigation, caught while implementing §2 Track A: the
fork's finding that `product-form.tsx`'s "the preview below" comment pointed at a MISSING
feature was half right — the comment genuinely is stale, but the described inline preview
was not an oversight. It was deliberately removed in an earlier commit (`f091c3d`,
"preview the product page before creating it") and replaced with the current whole-page
preview dialog, for a real, recorded reason: a bare description preview only answers "is my
HTML valid?", not "what will the shop actually look like?", which is the question an
operator has. Moving `RichTextPreview` back inline (the original plan for Track A) would
have quietly reversed that decision — caught only because doing so broke an existing test
whose own comment documented the reversal ("BEHIND THE EYE NOW, not under the field").
Reverted; only the stale comment was corrected, and the sanitisation-warning banner (which
does not touch the preview's location) shipped as planned.

**Source:** client bug report PDF (`Documento sin título (4).pdf`, 2 pages, Spanish,
supplied 2026-09-13), 3 numbered items, two illustrated with screenshots of the live
storefront/admin. Unlike the previous PDF (a feature/redesign wishlist), **every item here
is a reported defect** — something that already exists and behaves wrong, not something
new being requested. Each item is investigated against the actual current code (file paths
and line numbers below), not assumed from the client's description of the symptom.

**How to read this document:**

| Marker | Meaning |
|---|---|
| ✅ Done | Implemented, tested, and (where the fix is customer-visible) verified against the real running app |
| 🟡 Real fix, more involved | Root cause confirmed, not yet implemented — the correct fix touches more than one small edit |
| 🟡 Decided, not yet implemented | Was an open question; now settled (§4) and scoped, just not built yet |
| ❓ Open question | A real ambiguity not yet settled |

---

## 1. Variant selector — label, mandatory selection, hero image, per-variant photos

**Request (verbatim):** *"donde pone presentacion tiene que poner CONCENTRACIÓN, y que
sea obligatorio de seleccionar, y al seleccionar cada variante tendria que salir la foto en
grande y no se cambia, se queda la de perfil del producto, tambien no deja añadir foto a
mas de dos variantes, solo a las dos primeras, y hay productos que tienen hasta 7
variantes."*

This bundles four separate, independently-fixable issues.

### 1a. "Presentación" should say "CONCENTRACIÓN" — ✅ Done

`"Presentación"` is a **hardcoded section legend**, not per-product admin-entered data:
`apps/storefront/messages/es.json:259`, `"variantHeading": "Presentación"`
(`en.json:259` → `"Option"`). Each *option's own text* ("5 mg", "10 mg") comes from
`variant.name`, a per-locale field the admin types per variant — that is untouched by this
change. **This is a one-line copy edit** (`variantHeading` in both locale files), applies to
every product simultaneously, and needs no data migration: nothing in the schema or any
seeded product uses "Presentación" as a stored key.

**Files:** `apps/storefront/messages/{es,en}.json` (`product.variantHeading`).

**Implemented and verified live** against the real running storefront (a real multi-variant
product, `creatine-monohydrate`) — the picker legend now reads "CONCENTRACIÓN".

### 1b. Variant selection is not actually mandatory today — ✅ Done

Confirmed: `SelectedVariantProvider` (`apps/storefront/src/components/selected-variant.tsx:59-60`)
auto-selects `variants.find(isPurchasable) ?? variants.at(0)` on mount. A customer can click
"Añadir al carrito" (`product-purchase-panel.tsx:281-293`, enabled whenever `buyable`)
without ever having touched the picker. The client's complaint is accurate: nothing today
forces an active choice.

**Fix:** for a product with **more than one** variant, do not auto-select one on mount —
leave the picker in an unselected state and disable "Añadir al carrito" until the customer
picks. For a single-variant product, auto-selecting the only option is correct and should
stay (there is no real choice to force). This needs a small change in both
`selected-variant.tsx` (only auto-select when `variants.length === 1`) and
`product-purchase-panel.tsx` (buyable/add-button logic must account for "nothing selected
yet" as a real state, not just "selected variant is unavailable").

**Files:** `apps/storefront/src/components/selected-variant.tsx`,
`apps/storefront/src/components/product-purchase-panel.tsx`.

**Implemented as designed, plus one addition:** the context now exposes `hasChosen`
(`true` immediately for a single-variant product; `false` until `select()` is called on a
multi-variant one). The purchase panel gates `buyable` on it, drops the picker's "pressed"
state until a real choice is made, and shows a new hint line
("Elige una concentración para poder añadirlo al carrito.") explaining the disabled button
— disabling a control with no visible reason is its own small usability bug. A picker with
no visible, labelled options (unlabelled multi-variant data) is exempted from the gate, since
there would be nothing for the shopper to click to ever satisfy it. Verified live: the
button starts disabled and greyed out, no option shows selected, and clicking one enables
it and drops the hint — confirmed both via the rendered screenshot and by reading the
actual `aria-pressed` DOM state before and after the click.

### 1c. Hero image doesn't swap per variant — ✅ Done

**This is not a fresh request — it is the exact opposite of an answer the client already
gave earlier in this engagement.** `product-hero-image.tsx:6-22` carries a doc comment
recording the history directly: *"IT USED TO FOLLOW THE SELECTED VARIANT, and that was a
deliberate decision reversed deliberately... The listing and the detail page now agree
about what a product looks like."* It always renders `primaryMedia(product)`, never
`variant.image`, regardless of what's selected. This is precisely §13.8 of the previous
spec (`2026-09-12-storefront-visual-and-catalog-changes.md`), where the client's answer,
on record, was: **"keep current behavior — will NOT swap per variant."**

Two things are worth separating:
- **Per-variant thumbnails already exist and already work** — `variantMedia()`
  (`apps/storefront/src/lib/catalog/view.ts:101-108`) renders a small 28×28px photo beside
  each option in the picker, when the admin has uploaded one for that variant. Only the
  LARGE hero photo is fixed to the product's primary image.
- The fix itself (make the hero photo follow the selected variant when that variant has its
  own photo, falling back to the product's primary image otherwise) is small and
  well-understood — it is a straightforward revert of a change that was made once already.

**Decided 2026-09-13 (delegated to Claude — "decide for me"):** reverse §13.8. Filing this
as a bug report is itself the strongest available signal of current intent — someone at the
client looked at the live site, expected the hero photo to follow their variant pick, and
reported it as broken. That reading supersedes a same-engagement decision made in the
abstract before either side was looking at live behavior. The fix is the well-understood
revert already scoped above: hero photo follows the selected variant's own image when it
has one, falls back to the product's primary image otherwise — restoring the state
`product-hero-image.tsx`'s own doc comment says existed before §13.8's change, then wiring
it to the SAME `selected`/`hasChosen` state item 1b already introduced in
`selected-variant.tsx`, not a second, separate read of the picker.

**Shipped:** `ProductHeroImage` reads `useSelectedVariant()` and calls the already-existing,
already-tested `variantMedia(product, hasChosen ? selected : undefined)` — gated on
`hasChosen`, not on the preview `selected` value, so a multi-variant product's hero does
NOT swap to whichever variant previews first before a real choice is made (the exact defect
that motivated §13.8's original reversal). A single-variant product starts `hasChosen: true`
(item 1b), so its hero shows that variant's own photo immediately if it has one. Both
`product-hero-image.test.tsx` and the two page-level tests in `product-detail-page.test.tsx`
that pinned the old "never swaps" behavior were rewritten to assert the new, opposite
behavior — full storefront suite (57 files / 621 tests) passes, typecheck and lint clean.

**Files:** `apps/storefront/src/components/product-hero-image.tsx` (and its test file),
`apps/storefront/src/app/[locale]/products/[slug]/product-detail-page.test.tsx` (two tests
rewritten, not just re-passed).

### 1d. Can't add a photo past variant #2 — ✅ Done

**There is no hardcoded "2" anywhere.** Exhaustively checked the whole pipeline — the
per-row image cell (`product-form.tsx`'s `variantImageCell()`), the upload component
(`variant-image.tsx`, fully instance-scoped), the media DTO
(`catalog.dto.ts`'s `addMediaSchema`), and the service (`products.service.ts`'s
`addMedia`) — none of them cap variant count or index.

**The actual bug is on the EDIT page, and it's more serious than "can't add a photo":**
`apps/dashboard/src/lib/admin/actions.ts:151-171` (`updateProductAction`) **deletes
`variants` from the update payload entirely** — the code comment there says variants are
"edited through their own endpoint." That's true for variants that already exist server-side.
But clicking "Añadir variante" on the edit page only adds a row to **local React state** —
it has no server `id` yet, is never sent anywhere on Save, and **silently disappears with
no error message.** `product-form.tsx:779-787` confirms the mechanism: an unstored row (no
`id`) makes `variantImageCell()` return `null`, so **no upload control even renders** for
it — which is exactly "no deja añadir foto a más de dos" if the client's actual workflow is
adding new variants to an existing product and expecting to photograph them in the same
edit session.

(If the client instead means a product that ALREADY has 7 saved variants server-side, this
specific bug wouldn't apply — `toFormValues` maps every existing variant with no slice —
but the edit-page bug above is real and reproducible regardless, and is the far more likely
explanation given "solo a las dos primeras" reads like a count observed while actively
adding variants, not a fixed ceiling on old ones.)

**Scope turned out bigger than the report.** Investigating the reported symptom found that
the entire existing-variant-edit save path was ALSO a silent no-op — not just new-variant
creation. `updateVariant` (`PATCH admin/products/variants/:variantId`) and `addVariant`
(`POST admin/products/:id/variants`) both existed on the API and were completely unwired
from the dashboard; the edit page's form rendered fully editable price/SKU/stock/threshold
inputs for an existing variant that saved nothing at all on submit. Put to the client
(AskUserQuestion): fix both together, one coherent save path, rather than patch only the
narrower reported symptom. Answer: fix both together.

**Fix, as shipped:**
- `classifyVariantChanges` (new, `product-form.tsx`) diffs each submitted row against the
  stored variant it corresponds to (by id), splitting the result into three buckets: rows
  with no stored match (→ `addVariantAction`), existing rows with a changed price/SKU/
  name/options/tiers (→ `updateVariantAction`, carrying the row's `version` for optimistic
  concurrency), and existing rows with a changed reorder threshold or backorder flag (→
  `setVariantInventoryPolicyAction`, a separate unversioned endpoint). An untouched row
  makes no network call at all.
- `product-editor.tsx`'s `applyVariantChanges` runs those three buckets after the
  product-level save succeeds, collects failures per row rather than treating one stale
  version as a whole-save failure, then uploads any staged photo for a newly-created row
  once its real id comes back — matching the create flow's own SKU-matched attach.
- `initialStock` is deliberately **not** part of this fix for an existing row: it is a
  ledger balance, not a settable field, so it renders disabled with a hint pointing at the
  page's existing "Ajustar existencias" control. It stays a real, editable starting value
  for a brand-new row, where `addVariant` already accepts it.
- A schema-drift bug was caught and fixed in passing: the dashboard's own
  `updateVariantRequestSchema` was missing `priceTiers`, which the API's schema already
  accepted — saving a variant's volume tiers would have been rejected by the dashboard's
  mirror before ever reaching the API.
- `variantImageCell` (`product-form.tsx`) previously returned `null` — no upload control at
  all — for a newly-added row on the edit page, with a comment saying the form "does not
  create one." That was true before this fix and is not after it: the cell now renders the
  same staged-mode control the create page uses, so a brand-new row can be photographed in
  the same edit session its price and SKU are typed into.

**Verified live**, against the real API + Postgres + MinIO (`creatine-monohydrate`,
2 existing variants): edited one variant's price through the form and confirmed via direct
DB read that `priceGross` actually changed and `version` incremented (0→1); reverted it via
a second edit (version→2, confirming the sibling variant was untouched throughout); added a
brand-new variant row with a staged photo and confirmed both the variant row and its
`media_asset` (pointing at a real MinIO object) were created; corrected a slip in the
verification itself (reverted a price to the wrong sibling's original value on the first
pass — caught by rereading the DB, fixed with a third edit, version→3) and cleaned up the
test variant's rows afterward so the seed data is unchanged net of a `version` counter.

**Files:** `apps/dashboard/src/lib/admin/schemas.ts` (`priceTiers` on
`updateVariantRequestSchema`, `addVariantRequestSchema`), `apps/dashboard/src/lib/admin/api.ts`
(`addVariant`, `setInventoryPolicy`, and a response-shape fix to the pre-existing
`updateVariant`), `apps/dashboard/src/lib/admin/actions.ts` (`addVariantAction`,
`updateVariantAction`, `setVariantInventoryPolicyAction`),
`apps/dashboard/src/components/admin/product-form.tsx` (`VariantDraft.version`,
`classifyVariantChanges`, `onSubmit` signature, `initialStock` disabled state,
`variantImageCell`), `apps/dashboard/src/components/admin/product-editor.tsx`
(`applyVariantChanges`, `variantError`), `apps/dashboard/src/app/[locale]/(admin)/admin/products/[id]/page.tsx`
(doc comment), `apps/dashboard/messages/{es,en}.json`.

---

## 2. Product description — pasted HTML doesn't render as authored ("blue separators" missing)

**Request (verbatim):** *"la descripcion no me deja crearla con el codigo html que le
pego, no lo pone igual, por ejemplo quiero que se vean los separadores azules y no se ven en
la web."*

**Root cause confirmed — three separate, compounding facts, not one bug.**

**Nothing is actually being rejected at save time.** The description field's schema
(`libs/contracts/src/lib/catalog.ts:27`) is a plain `z.string().max(20_000)` — no HTML
validity check, no refine that could throw. The save almost certainly succeeds; "no me deja
crearla" most likely means "it won't let me have it the way I want," not a literal error
dialog (though a full HTML document with a pasted `<style>` block and lots of boilerplate
could in principle hit the 20,000-character cap — worth asking if that's ever actually
happened).

**1. The sanitizer strips `style` attributes everywhere, on purpose, and there is
currently no way to make a colored separator at all.** `libs/rich-text/src/index.ts`'s
`sanitizeRichText` runs on BOTH sides of the round trip: on write
(`products.service.ts:1505`, inside `sanitizeTranslations`) and again on render
(`apps/storefront/src/components/product-description.tsx`).
`RICH_TEXT_ALLOWED_ATTRIBUTES` (lines 142-165) allows `style` on **nothing** — documented
explicitly (lines 129-135) as a deliberate XSS defense: a `style` attribute can position an
element over site chrome or pull a remote resource via `url()`. `<hr>` is allowed but with
zero permitted attributes, and the storefront's own CSS
(`apps/storefront/src/app/globals.css:668`) renders every `<hr>` the same fixed way:
`.rich-text hr { border: 0; border-top: 1px solid var(--line); margin: 2em 0; }` — always
a thin gray line. **This isn't "the client's specific styling got stripped" — a colored
separator isn't achievable by ANY admin today, compliant or not.**

**2. The API already tells the dashboard when it modified the pasted HTML — the dashboard
just never listens.** `sanitizeTranslations` compares submitted vs. sanitized text per
locale and `admin-products.controller.ts:91-92` sets a response header
(`x-content-sanitized`, named in `catalog.constants.ts:43`) listing which locales were
changed — this is already tested (`admin-products.controller.test.ts:309`). But
`apps/dashboard/src/lib/api/http.ts`'s `apiRequest` (the lowest-level fetch wrapper) never
reads `response.headers` at all — it returns `{ ok: true, status, data }` and drops
everything else. That gets carried all the way through `AdminHttp`'s response shape
(`{status, body}`, `apps/dashboard/src/lib/admin/http.ts:49-53`) to `createProduct`/
`updateProduct`. **The admin has no way to learn their markup was modified** — which is
most of "no lo pone igual" right there, independent of what the sanitizer actually strips.

**3. An accurate preview exists but isn't where the admin is looking — and that turned out
to be deliberate, not an oversight.** `RichTextPreview` runs the identical sanitizer
client-side and would show the true, stripped-down result honestly — it's used in exactly
one place, `product-preview-dialog.tsx:452`, an opt-in modal behind a preview button, not
inline under the description textarea. The code comment there (~line 1082) still says "the
preview below", which reads as stale — but the inline preview genuinely was removed on
purpose (see the implementation note below), so the comment is a documentation bug to fix,
not a missing feature to restore.

**Two independent fix tracks:**

**Track A — transparency, ✅ Done, no security tradeoff.** Plumbed the existing
`x-content-sanitized` header through the response chain (`apiRequest` →
`ServerApiClient`/`AdminHttp` → `createProduct`/`updateProduct` → the create/update server
actions) and added a warning banner in `product-editor.tsx`, shown after a save whenever
any locale was rewritten ("Se ha eliminado formato no permitido de la descripción (por
ejemplo, colores o estilos personalizados). Revisa la vista previa para ver cómo ha
quedado."). The stale "preview below" comment in `product-form.tsx` is corrected to point
at the actual preview dialog. **Did NOT move `RichTextPreview` inline** — see the
implementation note at the top of this document for why that would have reversed a
deliberate, previously-recorded design decision, caught only because it broke an existing
test whose own comment named the reversal.

**Track B — an actual new capability, ✅ Done.** If the client
genuinely wants a colored/accented divider, the right way to add it without reopening the
`style`/arbitrary-`class` hole the sanitizer deliberately closed is a **narrow, closed
preset** — allow exactly one extra token, `class="divider--accent"`, on `<hr>` only, with
its actual color resolved by the storefront's own CSS variable (never a raw admin-supplied
color or style string).

**Decided 2026-09-13 (delegated to Claude — "decide for me"):** ship the fixed
accent-colored preset, not free-form styling. This is the smallest capability that answers
the visible complaint (there is currently no way to get anything but a thin gray line) with
zero weakening of the sanitizer's own security property — the allowlist grows by exactly
one token, tied to one element, resolving to one color the storefront itself controls.
Free-form admin CSS remains refused, which is the property this sanitizer exists for. Ships
as: one new allowed `class="divider--accent"` value on `<hr>` in `libs/rich-text`'s
allowlist, an "insert separator" affordance in the dashboard's description field that
inserts that exact literal markup at the cursor, and one new CSS rule
(`.rich-text hr.divider--accent`) resolving to `var(--color-accent)` alongside the existing
plain-`<hr>` rule.

**Mechanism (confirmed against the actual sanitizer/renderer):** `hr` is already allowed
with zero attributes; `RICH_TEXT_ALLOWED_ATTRIBUTES` needs exactly one new
VALUE-constrained entry — `{ name: "class", values: ["divider--accent"] }` on `hr` only
(the same value-constraint mechanism already used for `a`'s `target`), so any other class
value, or `class` on any other tag, still gets stripped. The description field
(`product-form.tsx`) is a **plain raw `<TextArea>`**, not a rich editor — its own doc
comment says so deliberately — so the insert control is a button that appends the literal
`<hr class="divider--accent">` markup to the current description text, not a
cursor-position insert (that would need a ref the shared `TextArea` doesn't expose, a
larger and unrelated change).

**A gap in this document's own original file list, caught by the scoping pass:**
`RichTextPreview` does NOT share the storefront's `.rich-text` CSS — it has its own
separate approximation, `.rich-preview`, in **`apps/dashboard/src/app/globals.css`** (not
the storefront's). Missing the matching rule there would leave the admin's own preview
dialog showing a plain gray line even after the fix ships — quietly reintroducing the exact
"preview doesn't match reality" gap Track A just closed. Both stylesheets are now in the
files list below.

**Shipped:** `RICH_TEXT_ALLOWED_ATTRIBUTES.hr` gained exactly one value-constrained entry,
`{ name: "class", values: ["divider--accent"] }` (the same mechanism `a`'s `target` already
used) — any other class value, or `class` on any other tag, still strips. The description
field's own "insert separator" button (`product-form.tsx`) appends the literal
`<hr class="divider--accent">` markup, since the field is a plain `<TextArea>` with no ref
for a cursor-position insert. Both stylesheets carry the matching rule
(`.rich-text hr.divider--accent` on the storefront, `.rich-preview hr.divider--accent` on
the dashboard, resolving to the same `var(--accent)`), so the admin's own preview dialog and
the real storefront page render the divider identically. New tests confirm the preset
survives the sanitizer, the dashboard preview, and the storefront's own render, and that
every other tag/value combination is still refused.

**Files:** `libs/rich-text/src/index.ts` (and its tests), `apps/storefront/src/app/globals.css`,
`apps/dashboard/src/app/globals.css`, `apps/dashboard/src/components/admin/product-form.tsx`
(insert-separator button + its test), `apps/dashboard/src/components/admin/rich-text-preview.test.tsx`,
`apps/storefront/src/components/product-description.test.tsx`,
`apps/dashboard/messages/{es,en}.json` (`insertDivider`). Track A's transparency-header
files were already shipped and needed no further change.

---

## 3. Product creation fails with "wrong password," losing all entered work — ✅ Done

**Request (verbatim):** *"no me deja crear productos aveces pone contraseña o usuario
incorrecto y no puedo guardarlo ni publicarlo y todo el trabajo de añadir todo se borra y
el producto no se crea."*

**Root cause confirmed — a 15-minute access-token lifetime colliding with a deliberate
decision to exclude POST requests from token refresh. This is NOT the admin 2FA-freshness
gate** (`roles.guard.ts`'s `assertFreshTwoFactor`) — that throws a `TWO_FACTOR_REQUIRED`
reason which maps to a *different* message ("No tienes permiso para hacer esto"), not the
text in the client's screenshot.

**The actual mechanism, fully traced:**

1. `JWT_ACCESS_TTL` defaults to **15 minutes** (`libs/config/src/schema.ts:99`).
2. `apps/dashboard/src/middleware.ts`'s `shouldAttemptRefresh()` returns **`false` for
   every non-GET request**, by deliberate design — the code comment there (lines 134-149)
   explains that refreshing on every request would let concurrent requests race to spend a
   single-use refresh token and trigger false replay-detection logouts, and calls the
   current state "a mitigation, not a lock."
3. Creating a product is a **POST** (a Server Action). An admin who opens the form with a
   fresh 15-minute token, then spends longer than that filling in several variants,
   translations, images and add-ons (entirely plausible — this is the same form item 1d
   describes), has a stale token by the time they click Guardar/Publicar. The middleware
   does not refresh it for that POST. The stale token reaches the API, which correctly
   401s. The dashboard renders `messages/es.json:1246`'s generic
   `"UNAUTHENTICATED": "Correo o contraseña incorrectos."` — a message written for the
   sign-in form, reused verbatim for any 401 anywhere in the app.
4. `client.ts` (~lines 97-104) documents the assumption that "a 401 reaching a page means
   the session genuinely died" — true for a GET page load, **false** for this specific
   Server Action case, precisely because of point 2.

This matches every reported symptom exactly: "a veces" (only once form-filling runs past
~15 minutes), the literal wrong-password text, and it's a real, reproducible design gap —
not user error, and not actually about credentials at all.

**Data loss is narrower than reported, worth stating precisely rather than over-promising a
fix for the wrong thing.** `actions.ts`'s `run()` wrapper catches every failure into a
typed result and never throws across the Server Action boundary or calls `redirect()`;
`product-editor.tsx`'s submit handler just calls `setError()` — no form reset, no
remount. **The entered data is not programmatically destroyed on this error.** What most
likely happens is the client sees "wrong password," doesn't understand it (they're clearly
logged in), and reloads or navigates away themselves — which THEN genuinely loses the
form. No draft-persistence mechanism (localStorage/sessionStorage) exists today for this
form to fall back on if that happens.

**Fix approach — ✅ Done.**

The safest fix is **not** to blindly flip `shouldAttemptRefresh` to `true` for POSTs — that
reintroduces the exact race the current code deliberately avoids. Better options, roughly
in order of how much they change:

- **Proactive client-side refresh on a timer** while a form with unsaved changes is open
  (e.g. refresh at ~12 minutes, before the 15-minute token actually expires), so the token
  backing an eventual POST is fresh by construction. Doesn't touch the POST-exclusion rule
  at all.
- **Detect a 401 specifically on this Server Action, refresh once, and retry the exact
  same submission transparently** — the admin never sees an error at all if the retry
  succeeds, and the underlying single-use-refresh-token race is contained because it's one
  deliberate, explicit refresh tied to one specific failed request, not every POST
  refreshing speculatively.
- **Raise `JWT_ACCESS_TTL`** — simplest, but weakens the security property the short TTL
  exists for, sitewide, for every session, to paper over one slow form. Not recommended as
  the primary fix.

**Shipped: retry-on-401, at the correct choke point.** `adminHttp()`
(`apps/dashboard/src/lib/admin/actions.ts`) — the ONE function every admin Server Action
calls to get its `AdminHttp` — now wraps `request()`: on a 401, it exchanges the session's
refresh token for a new pair (reusing the API's existing `/auth/refresh` call), persists it
via `writeSession`, and retries the SAME request exactly once against a freshly-built
client. On a refresh failure (token expired, revoked, or already spent by a concurrent
request) it calls `clearSession` and returns the ORIGINAL 401 unchanged — no loop, no second
attempt. This lives in `adminHttp()` specifically because every caller is a Server Action,
where a cookie write is legal; `createServerApiClient()` (used by server COMPONENTS on a
GET) is untouched and still does not retry, per its own doc comment's reasoning.

The token-merge step (`SessionPayload` + a fresh `AuthTokens` → a new `SessionPayload`) was
pulled out of `middleware.ts`'s own `rotate()` into `applyRefreshedTokens`
(`libs/session/src/session.ts`), so the GET-path refresh and this POST-path retry share one
merge instead of two copies that could drift.

**Secondary bug, fixed together as scoped:** `messageFor()` in `product-editor.tsx` now
takes `reason` as well as `code`, parses it against the same `authFailureReasonSchema`
`AdminErrorState` already uses for a page-LOAD 401/403, and branches three ways: a stale
2FA proof and a never-enrolled account each get `AdminErrorState`'s own existing copy
(`admin.common.twoFactorBody` / `enrolmentBody`) instead of a coarse fallback; a genuine
`UNAUTHENTICATED` (now reached only when the retry above ALSO failed to refresh) gets a new
shared key, `admin.common.sessionExpired`, hoisted from the copy that already existed at
one other scope (`admin.discounts.errors.UNAUTHENTICATED`) rather than inventing a third
copy of the same sentence. The old sign-in-flavoured `errors.UNAUTHENTICATED` ("Correo o
contraseña incorrectos") — the literal text in the client's bug report — is no longer
reachable from this form at all.

**Verified live**, against the real API + Postgres, the exact way this defect actually
occurs: booted the API with `JWT_ACCESS_TTL=5s` (rather than the real 15 minutes, to make
the wait practical), logged in, opened the edit page, waited past the access token's expiry
with the form open — precisely what an operator filling in a long form does — then saved a
price change. No error appeared at any point; the save succeeded silently, confirmed by a
direct DB read (`priceGross` and `version` both changed); the session cookie's value
changed (the rotated pair was persisted); and an immediate second save on the same page
also succeeded with no re-authentication, confirming the rotated session is genuinely
usable going forward, not a one-off. Both apps' full suites pass afterward: dashboard
92 files / 1412 tests, storefront 57 files / 621 tests, `libs/session` 4 files / 52 tests —
typecheck and lint clean on all three.

**Files:** `apps/dashboard/src/lib/admin/actions.ts` (`adminHttp()`, `refreshSession()`, and
their tests), `libs/session/src/session.ts` (`applyRefreshedTokens`, and its tests),
`apps/dashboard/src/middleware.ts` (now calls the shared helper instead of inlining the
merge), `apps/dashboard/src/components/admin/product-editor.tsx` (`messageFor`'s four call
sites, and new tests), `apps/dashboard/messages/{es,en}.json` (`admin.common.sessionExpired`).

---

## 4. Decisions (settled 2026-09-13, delegated to Claude — "decide for me")

All three questions below were originally raised as needing a client decision. The person
directing this engagement explicitly delegated the call rather than routing them back to
the client, so each is recorded here as decided, with the reasoning, rather than left open.

1. **Hero-image variant swap (§1c) — reverse §13.8.** A bug report is itself the freshest
   available signal of current intent: someone at the client looked at the live product
   page, expected the hero photo to follow their variant pick, and filed it as broken. That
   supersedes an abstract decision made earlier in the same engagement before anyone was
   looking at live behavior. Small, well-understood revert — see §1c for the fix.
2. **Colored description separators (§2, Track B) — ship the fixed accent preset, not
   free-form styling.** One new closed value (`class="divider--accent"` on `<hr>` only,
   colored by the storefront's own design token) answers the visible complaint without
   opening the `style`/arbitrary-`class` hole the sanitizer exists to close. See §2 Track B.
3. **Session-refresh fix approach (§3) — retry-on-401.** Best balance of safety and
   simplicity: no change to the existing single-use-refresh-token race mitigation for every
   other POST, no sitewide weakening of the access-token TTL, and the admin sees no error at
   all when the retry succeeds. See §3.

## 5. Suggested phasing

- **Phase 1 — quick, unambiguous fixes. ✅ Done.** §1a (label copy), §1b (mandatory variant
  selection), §2 Track A (surface the sanitization warning; the inline-preview half of the
  original plan was NOT built — see §1's note above on why moving the preview would have
  reversed a deliberate prior decision).
- **Phase 2 — the edit-page variant save path (§1d). ✅ Done.** Grew from "the photo bug"
  to the whole existing-variant-edit save path per the client's own scoping answer; shipped
  and verified live against the real API + Postgres + MinIO.
- **Phase 3 — everything decided in §4. ✅ Done.** §1c (hero-image reversal), §2 Track B
  (colored separator preset), §3 (session-expiry retry-on-401, shipped together with the
  `messageFor()` reason-routing fix). Nothing left blocked on a client decision, and nothing
  left unimplemented.
