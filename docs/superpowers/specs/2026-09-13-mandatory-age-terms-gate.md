# Mandatory age + terms gate on first visit — spec

**Status:** 2026-09-13. **Current, not historical** — same carve-out as the other
non-historical files in `docs/superpowers/**`
(`2026-09-12-storefront-visual-and-catalog-changes.md`,
`2026-09-13-admin-variant-description-session-bugs.md`).

**Progress: ✅ Done.** Implemented and verified live against a real browser. §2's decisions
were delegated ("go") and made using the evidence already gathered in §1 — see each item
below for the decision actually taken.

**Source:** client request PDF (`Documento sin título (5).pdf`, 1 page, Spanish, supplied
2026-09-13), containing one instruction and one reference screenshot:

> *"crear viñeta obligatoria aceptar los terminos y edad +18años, para acceder como la de
> onyxresearch.shop en español"*
> ("create a mandatory pop-up to accept the terms and 18+ age, to access [the site], like
> the one on onyxresearch.shop, in Spanish")

The screenshot shows onyxresearch.shop's own gate: a full-screen dark overlay with the
Onyx Research logo, a "RESEARCH USE ONLY" eyebrow, the heading "You must be 21 or older to
enter", body copy about research compounds not being for human or veterinary consumption,
links to "Terms" and an "RUO Agreement", a primary "I am 21 or older — Enter" button, a
secondary "Exit" button, and three trust badges below the fold (HPLC + MS TESTED, COA ON
EVERY LOT, DISCREET SHIPPING). The client is asking for **this UX shape** — a mandatory,
blocking first-visit interstitial — not a copy of that site's actual copy or branding; "en
español" is the one explicit adaptation already named.

---

## 1. What already exists — more than it first looks like

**No age-gate, interstitial, or first-visit modal exists anywhere in the storefront today.**
Searched thoroughly (age, 18, RUO, gate, interstitial, consent) — the only incidental hit
was an unrelated CSS class name. Nothing blocks or delays entry to any page currently.

**The legal CONTENT this gate would enforce already exists, in three places, and it is
already RUO-framed — not a generic supplement disclaimer:**

- The **homepage hero** (`apps/storefront/src/app/[locale]/page.tsx`, `heroNote` key),
  directly under the primary "browse products" button: *"Solo para uso en investigación de
  laboratorio"* ("Research use only").
- The **footer's compliance disclaimer** (`footer.tsx:174`, `data-testid="compliance-disclaimer"`):
  *"Solo para uso en investigación de laboratorio. Los productos de este sitio se venden
  exclusivamente con fines de investigación y no están destinados al consumo humano, uso
  médico, aplicaciones diagnósticas ni ningún otro uso in vivo. Al comprar, confirmas que
  eres investigador cualificado."* — links to `/terms`.
- The **Terms page's own "Elegibilidad" section**
  (`apps/storefront/src/app/[locale]/terms/page.tsx`, driven by `legal.terms.sections[0]`
  in `messages/{es,en}.json`), which already states the age requirement in prose:
  *"Debes tener al menos 18 años para comprar en NexumLabs. Al realizar un pedido confirmas
  que cumples este requisito. Nuestros productos se suministran solo para uso en
  investigación de laboratorio: no son aptos para uso humano ni veterinario..."*

So the site is **already, consistently** positioned — on the homepage hero, the footer, and
the Terms page — as selling research-use-only material, 18+, not for human consumption.
This lines up with real products already in the catalogue (BPC-157 is a well-known
"research peptide" commonly sold under exactly this RUO framing). **Worth a one-line
confirmation before writing gate copy anyway** (§2.1): this project's own `CLAUDE.md`
describes the platform generically as "a precision sports supplements e-commerce
platform," which reads differently from "research use only, not for human consumption" —
the actual site copy is consistent and looks deliberate, but a gate is exactly the kind of
new, prominent, must-click-through surface where getting the legal framing wrong for real
would be worse than getting a label wrong somewhere quieter.

**Only one legal page exists** — `/terms` (`legal.terms` in messages) — covering both the
age requirement and the RUO framing in one place. There is **no separate "RUO Agreement"
page**, unlike the reference site's two-link pattern. `/privacy` also exists as its own
route, unrelated to this request.

---

## 2. Decisions (settled 2026-09-13, delegated — "go")

1. **RUO framing — confirmed, matches the rest of the site.** Shipped copy reuses the same
   vocabulary already established in the hero, footer, and Terms page ("uso en
   investigación de laboratorio", "investigador cualificado"), not a third framing.
2. **18, not 21.** Used everywhere in the gate, matching the client's own instruction and
   the existing Terms page.
3. **One link, to the existing `/terms` page.** No second "RUO Agreement" page was created.
4. **"Salir" navigates off-site**, to `https://www.google.com`. `window.close()` was
   rejected once actually considered: it is a silent no-op for a page the browser opened
   normally (not one a script opened), which would make the button appear to do nothing —
   worse than a real, working redirect.
5. **No expiry.** A `localStorage` flag (`nexum_age_gate_ok`) is set once and never
   re-checked against a date or a Terms version. Simplest option, as recommended; revisit
   only if a specific compliance reason to re-ask ever comes up.
6. **Post-hydration client component, not a pre-hydration inline script.** Matches
   `UnverifiedBanner`'s established pattern exactly, as recommended.

---

## 3. Technical shape

**Must be a client component, resolving on mount — not server-rendered per visitor.**
Every catalogue route is ISR (`revalidate = 60`); the root layout
(`apps/storefront/src/app/[locale]/layout.tsx`) is an async server component that
deliberately never resolves anything visitor-specific, for exactly the reason `Header` and
`UnverifiedBanner` already don't: whatever renders there gets baked into the shared,
cached HTML. `UnverifiedBanner` is the direct precedent to build from — a client component
mounted as a bare sibling in the layout tree, `undefined` initial state ("not resolved
yet"), renders nothing once it knows the answer. This gate follows the same shape, but
checks `localStorage` on mount rather than calling an API, and — unlike
`UnverifiedBanner`, which is explicitly "a prompt, not a gate" — this one actually has to
block: no Escape-to-dismiss, no click-outside-to-dismiss, and everything behind it
inert (`aria-hidden`/inert on the rest of the tree, or a scrim that intercepts every
pointer event) until "Enter" is pressed.

**No shared Dialog/Modal component exists to reuse.** `libs/ui` is a shell (barrel-only).
`cart-drawer.tsx` has the closest hand-rolled accessible-overlay pattern in this codebase —
`createPortal` into a `fixed inset-0` wrapper, a scrim, a `role="dialog"` panel, a focus
trap — but it is dismissible by design (Escape, scrim click), which a mandatory gate must
NOT be. Follow its portal/focus-trap mechanics, not its dismiss behavior.

**No "remember this browser" mechanism exists yet, and `localStorage` is not used anywhere
in this app today** — the cart token (`lib/api/cart-token.ts`) uses a COOKIE specifically,
and its own doc comment explains why: the token has to be readable by a future server
component, which a cookie can do and `localStorage` cannot. That reasoning does not apply
here — nothing server-side ever needs to know whether a visitor has seen the gate — so
`localStorage` is the right, simpler choice for this specific case, but it would be a
genuinely new mechanism in this codebase, not a second use of an existing one.

**A client-side overlay cannot literally hide content from a crawler that does not execute
JavaScript** — no implementation of this request changes that; it's the same limitation
every real age-gated site (onyxresearch.shop included) has. `ProductJsonLd` and the rest of
this site's structured data are server-rendered and unaffected either way. Not a defect to
solve here, just worth knowing the gate is a UX/compliance affordance for a real browser,
not a content-access control.

**Existing e2e blast radius.** Three Playwright spec files do a bare `page.goto()` against
a storefront route with no gate to dismiss today: `locale-smoke.spec.ts`,
`storefront.spec.ts`, and `checkout-return.spec.ts` (16 `page.goto()` calls total). Once
this ships, every one of them needs either a dismissal step or a pre-seeded `localStorage`
flag in test setup, or they will all fail against a gate they don't know to close first.

**Message namespace.** Existing top-level keys in `messages/{es,en}.json`: `marquee, meta,
common, footer, home, products, product, cart, checkout, bundles, faq, contact, affiliate,
legal, signIn, signUp, verifyEmail`. The new `ageGate` namespace fits this convention, and
its copy matches — deliberately, not by coincidence — the existing `footer.disclaimer*` and
`legal.terms.sections[0]` copy, per §2.1.

**Visual design — shipped dark, matching the site's OWN existing dark palette.** Checking
`globals.css` found this was never a choice between the reference's dark theme and an
unrelated one: `--dark`/`--dark-2`/`--dark-card`/`--on-dark`/`--on-dark-muted`/`--dark-line`
already exist and are already used by the footer — the exact section carrying this same
disclaimer copy today. The gate reuses those tokens directly rather than inventing new
colors or copying the reference site's own palette.

**Trust badges — deliberately not built.** The reference shows three below the CTAs (HPLC
+ MS TESTED, COA on every lot, discreet shipping). The client's own instruction asked for
"aceptar los terminos y edad +18años," not decorative badges, and no reusable trust-badge
component exists to build them from — adding one would be new decorative surface nobody
asked for. Left out; revisit only if asked for specifically.

## 4. Real bug caught during implementation, before it shipped

Adapting `cart-drawer.tsx`'s "make everything else `inert` while open" effect dropped one
line without noticing: that effect excludes the drawer's OWN overlay element from the
elements it hides (`if (overlay !== null && child.contains(overlay)) continue;`), because
both the drawer and the age gate are portaled as direct children of `<body>`, alongside
whatever else is there. The first draft of `AgeGate` omitted that exclusion, so the effect
marked the gate `inert` + `aria-hidden` **on itself** — which does not just hide it from a
screen reader, `inert` also disables pointer events and focus on the whole subtree. The
gate would have rendered, and then made its own "Enter" and "Salir" buttons unclickable.
Caught immediately by `age-gate.test.tsx`'s own tests failing with "unable to find
role=dialog" (an `aria-hidden` element is excluded from the query), not by manual
inspection — worth recording as the reason that test suite exists at all.

## 5. What shipped, and how it was verified

- `apps/storefront/src/components/age-gate.tsx` (new) — client component, `localStorage`
  gate, hand-built accessible dialog (portal, tab trap, body-inert) adapted from
  `cart-drawer.tsx`'s pattern with every dismiss path removed.
- `apps/storefront/src/app/[locale]/layout.tsx` — mounts `<AgeGate />`, outside
  `CartProvider` (needs no cart context), before `Header`.
- `apps/storefront/messages/{es,en}.json` — new `ageGate` namespace.
- `apps/storefront-e2e/src/fixtures.ts` (new) — a shared `test`/`expect` re-export that
  seeds the gate's `localStorage` flag via `page.addInitScript()` before every navigation,
  so the three pre-existing spec files (`locale-smoke.spec.ts`, `storefront.spec.ts`,
  `checkout-return.spec.ts`) needed only a one-line import change each, not a
  dismissal step per test.
- **Unit tests** (`age-gate.test.tsx`, 8 cases): shows/hides based on the stored flag,
  labelled modal semantics, genuinely hides the rest of the page from assistive tech
  (not just visually), does not close on Escape, traps the tab cycle, persists acceptance
  across a re-render, links the real `/terms` page, and "Salir" navigates off-site.
  Hit — and worked around — a pre-existing gap in this repo's own test environment:
  `window.localStorage` is `undefined` under this Node/jsdom combination (confirmed
  directly; nothing here had ever tested `localStorage` before), fixed with a small
  in-memory shim in the test file itself, the same way `product-editor.test.tsx` already
  shims `URL.createObjectURL` for a jsdom gap of its own.
- **Live verification**, against the real dev server in an actual browser (not just
  jsdom): a fresh browser context shows the gate immediately; the hero's own CTA link is
  unreachable by role while it is open (proving the block is real, not just visual);
  Escape and clicking the background both do nothing; pressing "Entrar" dismisses it,
  persists the flag, and a reload does not show it again; a second, separate fresh context
  clicking "Salir" lands on `https://www.google.com`.
- **The full e2e suite was run live** (real API + Postgres, real dev server) to check for
  regressions. It surfaced 5 pre-existing failures, confirmed — by running the identical
  suite against the commit before any of this work, via `git stash` — to already fail
  identically with none of these changes present: two `storefront.spec.ts` tests assert on
  homepage copy (`home.title`/`kicker` in `messages/{es,en}.json`) that a prior redesign
  left stranded — the actual rendered hero uses different keys entirely (`heroLede`,
  `heroTitleEm`, etc.) — and three more hit a `strict mode violation` because a product
  detail page now has 5 elements matching "Añadir al carrito" (the main button plus a
  since-added related-products rail's own quick-add buttons), not the 1 these tests were
  written against. Both are real, pre-existing staleness in `storefront.spec.ts`,
  unrelated to this feature and out of this task's scope — left as found, not fixed here.
- Full suites pass otherwise: `storefront` 58 files / 629 tests, typecheck and lint clean;
  `storefront-e2e` typecheck and lint clean, 10/15 tests passing (5 pre-existing failures
  above).

## 6. Suggested phasing

Done in one pass — the decisions in §2 didn't have different implementation shapes worth
splitting across phases once made. The pre-existing `storefront.spec.ts` staleness found in
§5 is a separate, unrelated cleanup the client hasn't asked for yet.
