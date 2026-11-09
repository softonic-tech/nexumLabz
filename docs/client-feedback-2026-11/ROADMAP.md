# Nexum Labs: Client Feedback Roadmap (November 2026)

**Source:** client PDF "Documento sin título (10)", received 2026-11-01. The images from the PDF are saved in [`assets/`](./assets).
**Also referenced:** a client video that isn't in this repo. Items marked 🎥 depend on it, so watch it before you start those.
**Reference sites the client named:** [optima-labs.eu](https://optima-labs.eu) (layout, header, footer, admin analytics), [mypept.eu](https://mypept.eu) (age gate), [pepnova.uk](https://pepnova.uk) (reviews and quantity discount), [case-peptides.com](https://case-peptides.com) (trust strip).

---

## How to use this file

- Every item has an ID (`NX-xx`), a checklist of subtasks and acceptance criteria.
- When you finish a subtask, change `- [ ]` to `- [x]`.
- When **all** subtasks of an item are done, update its row in the status table below: set it to ✅ and add the date and commit hash.
- Status legend: ⬜ Not started · 🟡 In progress · ⛔ Blocked (waiting on the client, see the questions) · ✅ Done
- Production steps an item needs (env vars, migrations, uploads) are collected in the [Deploy checklist](#deploy-checklist) so nothing gets lost between the code and the server.
- Client decisions are tracked in the [Open questions](#open-questions-for-the-client) section. Mark each one answered and write the answer there.

---

## Status overview

| ID | Item | Phase | Size | Blocked by | Status |
|---|---|---|---|---|---|
| NX-01 | Remove Meta (Facebook) and TikTok pixels | 0 · Quick wins | S | Q1 | ✅ 2026-11-01 |
| NX-02 | Add Google Tag Manager `GTM-KCDK35KC` | 0 · Quick wins | S | Q2 | ✅ 2026-11-01 |
| NX-03 | Menu: "Análisis COA" becomes "Certificates" | 0 · Quick wins | S | (Q3) | ✅ 2026-11-01 |
| NX-04 | Favicon | 0 · Quick wins | S | (Q7) | ✅ 2026-11-01 |
| NX-05 | English as the main (default) language | 1 · Languages | M | Q4, Q5 | ✅ 2026-11-01 |
| NX-06 | Add Dutch (Nederlands) | 1 · Languages | L | Q6 | ✅ 2026-11-01 |
| NX-07 | New logo across the site | 2 · Brand and entry | S | Q7 | ✅ 2026-11-01 |
| NX-08 | Age gate redesign (blurred site, language flags, 18+) | 2 · Brand and entry | M | NX-06, NX-07, Q8 | ✅ 2026-11-01 |
| NX-09 | Header: hamburger left, logo center, search and cart right | 3 · Header and home | M | Q9 | ✅ 2026-11-01 |
| NX-10 | Home page: new section order (client sketch) | 3 · Header and home | M | Q10 | ✅ 2026-11-01 |
| NX-11 | Full-width hero banner with live, translatable text | 3 · Header and home | M | Q11 | ✅ 2026-11-01 |
| NX-12 | Trust strip under the banner (4 items) | 3 · Header and home | S | Q12, Q13 | ✅ 2026-11-01 |
| NX-13 | Featured products: 8, in admin order, no bundles | 3 · Header and home | S | — | ✅ 2026-11-01 |
| NX-14 | Categories section (well ordered, good design) | 3 · Header and home | M | Q14 | ✅ 2026-11-01 |
| NX-15 | Certificates section | 3 · Header and home | S | — | ✅ 2026-11-01 |
| NX-16 | "Join our Telegram community" block | 3 · Header and home | S | Q15 | ✅ 2026-11-01 |
| NX-17 | Footer: brand icon and description text (like Optima) 🎥 | 3 · Header and home | S | NX-07 | ✅ 2026-11-01 (🎥 not seen) |
| NX-18 | Quantity discount up to 3 units, on cards and product page 🎥 | 4 · Conversion | M | Q16 | ✅ 2026-11-01 (🎥 not seen) |
| NX-19 | Star ratings and reviews ⚠️ 🎥 | 4 · Conversion | L | Q17 | ⛔ |
| NX-20 | Admin: sales and clicks by source (TikTok, Instagram, Facebook, SEO) | 5 · Admin analytics | L | Q18 | ✅ 2026-11-01 |
| NX-21 | Mobile-first QA and release | 6 · QA | M | all | 🟡 automated checks done; device checks and release pending |

**Suggested order:** Phase 0, then 1, 2, 3, 4, 5. Do Phase 1 (languages) before the age gate, header and home work, because every new string has to be written in en, es, fr and nl.

**Mobile first, always.** The client was explicit that most traffic comes from mobile. Every UI item below must be designed and checked at 360–414 px width first.

---

## Phase 0: Quick wins

### NX-01 · Remove the Meta (Facebook) and TikTok pixels
> *"quitame el pixel de facebook y el pixel de tiktok que tengo actualmente conectados a la web."*

**Current state**
- Browser pixels are injected after cookie consent in `apps/storefront/src/components/analytics.tsx`, using `NEXT_PUBLIC_META_PIXEL_ID` and `NEXT_PUBLIC_TIKTOK_PIXEL_ID`.
- `apps/storefront/src/lib/analytics/trackers.ts` sends `fbq`/`ttq` events: ViewContent, AddToCart, InitiateCheckout, Purchase.
- Server-side purchase reporting to the Meta Conversions API and the TikTok Events API lives in `apps/api/src/modules/ads/` (commits `487f70f`, `34c06ff`). It uses `META_PIXEL_ID`, `META_CAPI_ACCESS_TOKEN`, `TIKTOK_PIXEL_ID` and `TIKTOK_EVENTS_ACCESS_TOKEN` from `libs/config/src/schema.ts`.

**Tasks**
- [x] Remove the Meta Pixel and TikTok Pixel `<Script>` blocks from `analytics.tsx`.
- [x] Remove `fbq`/`ttq` dispatch, `metaPixelId()` and `tiktokPixelId()` from `trackers.ts`. Update `consentTrackersConfigured()`. Keep the GA, dataLayer and Umami events.
- [x] Keep `captureClickIds()` (fbclid/ttclid). NX-20 needs it to recognise visits that came from Meta or TikTok.
- [x] Server side (**Q1**): default taken — the module stays in code and only runs when its four API env vars are set. Unsetting them in production is in the Deploy checklist; delete the module later if the client confirms.
- [x] Remove `NEXT_PUBLIC_META_PIXEL_ID` and `NEXT_PUBLIC_TIKTOK_PIXEL_ID` from `.env.example`, `apps/storefront/.env.local.example` and the storefront `Dockerfile` build args. (Production env: Deploy checklist.)
- [x] Update the cookie banner copy `cookies.message` in every locale. It no longer names vendors. The privacy policy never listed Meta or TikTok — but it says the site uses **no** measurement cookies at all, which is already untrue with GA and will stay untrue with GTM. That legal text needs the client's own correction (see Q20).
- [x] Update `analytics.test.tsx` and `trackers.test.ts`.

**Acceptance**
- On production there are no requests to `connect.facebook.net` or `analytics.tiktok.com` in DevTools, and Meta Pixel Helper finds no pixel.
- The cookie banner and privacy policy no longer mention Meta or TikTok.

---

### NX-02 · Add Google Tag Manager (`GTM-KCDK35KC`)
> *"añadir tag manager a la web … immediately after the `<head>` element. Don't add more than one Google tag to each page."*

**Notes**
- The snippet the client pasted is a mix of the GTM loader (`gtm.js?id=GTM-…`) and the gtag bootstrap. Implement the **standard GTM container snippet** in `<head>` plus the `<noscript>` iframe right after `<body>`, with the same container ID.
- The site sells across the EU, so tags that set cookies must not fire before consent (GDPR/ePrivacy). Use **Google Consent Mode v2**: default everything to `denied` before GTM loads, then update to `granted` when the visitor accepts in the existing cookie banner.
- A Google tag is already on the site: GA4 loads directly through `NEXT_PUBLIC_GA_MEASUREMENT_ID` in `analytics.tsx`. If GA4 is going to be configured inside GTM, the direct tag has to go, or every pageview is counted twice (**Q2**).

**Tasks**
- [x] Add `NEXT_PUBLIC_GTM_ID=GTM-KCDK35KC` (env-configurable, with a format check like the other tracker IDs). Wired into `.env.example`, `apps/storefront/.env.local.example` and the Dockerfile build args.
- [x] Load GTM from the `<Analytics />` component in the root layout. **Deviation from Google's install note, on purpose:** the container loads only after the visitor accepts cookies (same basic-consent rule as GA4), not "immediately after `<head>`", and there is no `<noscript>` iframe — both would run the container before any consent. The client should know this when his marketer checks the install.
- [x] Consent Mode v2: the loader declares the consent state on the dataLayer before `gtm.js` runs. Since the container only ever loads after "accept", the state is `granted` for all four signals; a visitor who declines never gets the container at all.
- [x] Push ecommerce events to `dataLayer` in GA4 format (`view_item`, `add_to_cart`, `begin_checkout`, `purchase`) from `trackers.ts`, so tags inside GTM can use them.
- [x] The GTM loader uses a local consent helper and never defines a global `gtag`, so it can't collide with the direct GA4 tag. Whether the direct GA4 tag stays is now pure config (**Q2**): unset `NEXT_PUBLIC_GA_MEASUREMENT_ID` if GA4 is configured inside GTM.
- [x] Make sure the cookie banner shows whenever GTM is configured (`consentTrackersConfigured()`).
- [x] Check that no CSP header blocks `www.googletagmanager.com` (the storefront sets none).
- [x] Tests for the loader, consent gating and dataLayer pushes.

**Acceptance**
- GTM Preview / Tag Assistant connects to production.
- Before consent, only consent-exempt tags fire. After "Accept", consent updates to granted.
- There is exactly one Google tag per page.

---

### NX-03 · Menu: "Análisis COA" becomes "Certificates"
> *"donde pone análisis COA en el MENÚ que ponga: CERTIFICATES"*

**Current state:** the label comes from `common.nav.coa` ("Análisis COA") and is used in `header.tsx`, the footer link columns and the `/coa` page.

**Tasks**
- [x] Change `common.nav.coa` in every locale: en **Certificates** · es **Certificados** · fr **Certificats** · nl **Certificaten** (nl comes with NX-06).
- [x] Use the same wording in the footer (a new "Certificates" link in the Shop column — there was none before) and in the admin's descriptions of that page. The `/coa` page title already read "Batch certificates of analysis", so it stays. The home buttons come with NX-11.
- [x] **Q3:** *default taken* — the URL stays `/coa`, so no links or SEO break. Renaming it later is a redirect plus a find-and-replace.
- [x] Update `header.test.tsx` and `footer.test.tsx` (`coa-page.test.tsx` doesn't assert the label).

**Acceptance:** the menu shows "Certificates" in each language, and no "Análisis COA" is left on the site.

---

### NX-04 · Favicon
> *"poner favicon en la web"*

**Asset:** `assets/05-favicon-source.png` (1254×1254). It sits on a **white** background, so it needs a transparent export with the rounded-square icon.

**Current state:** there is no favicon at all, neither in `public/` nor as an `app/icon` file.

**Tasks**
- [x] Export a transparent PNG from the source: the white background is cut away along the rounded square with anti-aliased edges (`assets/05b-favicon-transparent-1024.png`). A vector from the client (**Q7**) would still be sharper.
- [x] Add Next.js file-convention icons to `apps/storefront/src/app/`: `favicon.ico` (16/32/48), `icon.png` (256) and `apple-icon.png` (180, on white because iOS fills transparency with black).
- [x] Add a web manifest (`src/app/manifest.ts`) with 192/512 icons and `theme_color` set to the brand blue, plus a test that the icons it names exist at the sizes it claims.
- [x] Optional: use the same favicon for the dashboard (`apps/dashboard/src/app/`).

**Acceptance:** the icon shows in desktop browser tabs, on the iOS "Add to Home Screen" icon and on Android Chrome.

---

## Phase 1: Languages

### NX-05 · English as the main language
> *"cambiar la web a idioma principal a inglés"*

**Current state**
- `libs/i18n/src/lib/locale-routing.ts` has `DEFAULT_STOREFRONT_LOCALE = "es"` with the `as-needed` prefix. Spanish is served at `/`, English at `/en` and French at `/fr`.
- In Prisma, `preferredLocale` and four other `locale` columns default to `es`.
- Content fallback (`pickLocaleText` in `apps/storefront/src/lib/catalog/view.ts`) falls back to the default locale.
- There are hard-coded `"es"` fallbacks: `age-gate.tsx` (`initialLocale`), `header.tsx` (`activeLocale`), and possibly the API email locale, the maintenance page and others.

**Tasks**
- [x] Set `DEFAULT_STOREFRONT_LOCALE = "en"`. English then lives at `/` and Spanish moves to `/es/...`. The Whop return URL follows automatically because it uses the same constant. A new `CONTENT_SOURCE_LOCALE = "es"` keeps Spanish as the fallback for missing product/blog translations (operators write in Spanish first), so the switch can't blank out untranslated content.
- [x] **Q4:** *default taken* — the browser's language no longer redirects anyone (the storefront middleware hides `Accept-Language` from next-intl), so a first visit to `/` is English and the age gate asks. An explicit choice (the `NEXT_LOCALE` cookie set by the gate or the header switcher) still sticks on later visits.
- [x] Search for hard-coded `"es"` fallbacks across `apps/storefront`, `apps/api` and `libs` and switch them to the shared default constant. Fixed: age gate, global error page, auth email links, the dashboard's label redirect, and the order links in customer emails (now in the order's own language — before, every one would have opened in English). Content and admin-only fallbacks to Spanish are deliberate and stay.
- [x] ~~Prisma migration for `@default(es)` columns~~ — not needed: every writer passes the locale explicitly, so the column defaults never decide what a customer sees. Left as they are to avoid a migration with no visible effect.
- [ ] **Content audit:** list every product, variant, category, add-on, certificate and blog post with missing `en` text, and fill the gaps with the existing DeepL module (`apps/api/src/modules/translation/`). Nothing shows blank now (Spanish is the content fallback), but an English page with Spanish product copy still looks wrong. Needs the production database — see the Deploy checklist.
- [x] SEO: `hreflang` alternates now include `x-default` → the English URL (sitemap and page metadata), and `robots.ts` derives the cart/checkout disallows from the locale list instead of a hand-kept one. Old `/en/...` URLs redirect to `/...` through next-intl.
- [x] **Q5:** the dashboard now reads the same routing constants as the storefront (it was a hand-kept copy that would have sent English customers to a Spanish account area). The dashboard keeps next-intl's browser-language detection, so an operator with a Spanish browser still gets the admin in Spanish.
- [x] Update the tests that assume `es` is the default — unit tests in libs/i18n, storefront, dashboard and API, plus the storefront and dashboard e2e specs. (Several were already failing before this change because French had been added without updating them; those are fixed too.)

**Acceptance**
- A fresh browser at `nexumlabs.eu/` gets English.
- `/es`, `/fr` and `/nl` work.
- Checkout return works in every locale.
- New customers get English emails by default.

---

### NX-06 · Add Dutch (Nederlands)
> *"añadir el idioma neerlandés (holanda) en la web"*

**Precedent:** French was added in commits `9867ce7` (storefront, API, contracts, DB) and `e9ced86` (dashboard). Follow the same file list.

**Tasks**
- [x] Contracts: add `"nl"` to `localeSchema` in `libs/contracts/src/lib/common.ts`.
- [x] DB: add `nl` to `enum Locale` in `schema.prisma`, with migration `20261101120000_add_dutch_locale`.
- [x] Storefront strings: `apps/storefront/messages/nl.json`, translated from `en.json` (informal "je" for the shop, formal "u" for the legal pages), validated for identical keys, placeholders and links.
- [x] Dashboard strings: `apps/dashboard/messages/nl.json`. Everything customers see (sign-in, account, orders, returns, partner area) is Dutch; the **admin** section is left in English on purpose — operators work in Spanish or English.
- [x] **Legal pages** (terms, privacy, returns, shipping, disclaimer) translated in full. They are machine translations and **need a review by a Dutch speaker / the client's lawyer before going live** (**Q6**). Like the Spanish and French versions, a few clauses stay in English on purpose (the US FDA statement and the capital-letter liability clauses).
- [x] Emails: Dutch orders get dates and amounts in `nl-NL`, and the 10% offer email has Dutch copy. The other customer emails fall back to **English** for Dutch orders — exactly how French orders work today; writing full Dutch (and French) email copy is a follow-up.
- [x] DeepL: `nl` mapped in `apps/api/src/modules/translation/deepl.gateway.ts` (the controller already accepts any served locale).
- [x] Admin editors: the product form gets a Dutch tab (with "translate from Spanish"), and the blog editor an "Include a Dutch version" toggle like the French one.
- [ ] Backfill Dutch content for every existing product, category and blog post with DeepL — needs production data (Deploy checklist). Until then Dutch pages show the Spanish product copy (the content fallback).
- [x] Dutch country names and sort order in `apps/storefront/src/lib/countries.data.ts` (generated with the same ICU/CLDR as the rest), `nl-NL` money/date formatting, a Dutch maintenance page, and hreflang/sitemap/robots (they derive from the locale list).
- [x] Header language switcher (`header.tsx`): NL flag and "Nederlands", and the locale list now comes from `STOREFRONT_LOCALES`.
- [x] Tests: message-key parity, countries, locale routing, sitemap/hreflang, blog editor and the dashboard language links include `nl`. Also fixed two dashboard tests that had been failing since French was added.

**Acceptance**
- `/nl` serves the whole storefront in Dutch: pages, product content, checkout, emails and legal pages.
- There are no missing message keys.

---

## Phase 2: Brand and entry

### NX-07 · New logo
> *"poner nuevo logo"*

**Asset:** `assets/06-logo-new.png` (1672×941, on a **white** background, not transparent). It's the icon plus "NEXUM | LABS".

**Tasks**
- [x] Transparent logo cut from the client's PNG (white removed with anti-aliased edges, `assets/06b-logo-transparent.png`). The white version for dark backgrounds is the existing `.brand__logo--on-dark` CSS filter, so no second file is needed. A vector from the client (**Q7**) would still be sharper at large sizes.
- [x] Replace `apps/storefront/public/logo.png` and its intrinsic size (1200×322) everywhere it's used: `header.tsx`, `age-gate.tsx`, `footer.tsx`. (The maintenance page is text-only.)
- [x] Dashboard shell and emails use a text wordmark, not the image, so nothing to replace there. ~~Open Graph image~~ — the site has none yet; adding one is a separate SEO item.
- [x] Size it for the centered header slot — done with NX-09.

**Acceptance:** no old logo is left anywhere: storefront, dashboard, emails, social previews.

---

### NX-08 · Age gate redesign
> *"Lo primero que sale en la web quiero que sea así de este estilo, que se vea borroso de fondo la web, el logo de nexum y texto de arriba igual en inglés y que salga la opción que diga: SELECT LANGUAGE y debajo que no salga un desplegable, que se vean las banderas francia, holanda, españa y que elijan una … FRANÇAIS / DUTCH / ENGLISH / ESPAÑOL y después la opción de si tienen más de 18 años"*

**Reference:** `assets/01-age-gate-reference-mypept.jpg` (mypept.eu).

**Current state:** `apps/storefront/src/components/age-gate.tsx` is a full-screen **solid dark** overlay with a `<select>` for the language and Enter/Exit buttons. The answer is stored in localStorage under `nexum_age_gate_ok_v2`. The cookie banner and email offer wait for `AGE_ACCEPTED_EVENT` (`lib/age-gate.ts`).

**Target layout (top to bottom)**
1. The site is visible behind the gate, **blurred**.
2. A centered light card containing:
3. The **new Nexum logo**.
4. A heading and short text in English, for example *"Before you enter. Our products are exclusively intended for scientific and laboratory research purposes."* The text switches live to the language the visitor picks.
5. **SELECT LANGUAGE**, followed by 4 flag tiles with **no dropdown**: 🇫🇷 FRANÇAIS · 🇳🇱 DUTCH · 🇬🇧 ENGLISH · 🇪🇸 ESPAÑOL.
6. **ARE YOU 18 OR OLDER?** with Yes / No buttons.
7. An **Enter** button.

**Tasks**
- [x] Overlay: a translucent scrim with `backdrop-filter: blur(10px)` over the rendered page. Keeps the inert/aria-hidden/no-dismiss behaviour. Fallback for browsers without backdrop-filter: a darker scrim.
- [x] Card: light background, rounded, shadow, 440 px max. Checked at 360×640, 390×844 and desktop (`assets/preview-age-gate-mobile.png`); below 380 px the flags go 2×2 with the name beside the flag so everything fits without scrolling.
- [x] Language picker: 4 flag tiles in the client's order (FR, NL, EN, ES), a `radiogroup` with arrow keys and roving focus, current locale preselected. Flags moved to a shared `language-flag.tsx` used by the header too.
- [x] Age question: Yes/No radios. "No" shows a short explanation with a "Leave the site" button (to google.com) instead of throwing the visitor out on a mis-tap.
- [x] Enter stays disabled until "Yes" is selected (a language is always selected). On Enter the acceptance is stored and the visitor is taken to the chosen language; next-intl's router writes the `NEXT_LOCALE` cookie so the choice sticks.
- [x] Terms link kept in the small print; no "by continuing you accept cookies" line — cookie consent stays an explicit choice in the banner.
- [x] **Q8:** *defaults taken* — the tile says **DUTCH** exactly as the client wrote it (switching to "Nederlands" is one string, `ageGate.dutch`), and the storage key is bumped to `_v3` so every returning visitor sees the new gate once.
- [x] Add `ageGate` copy for all 4 locales, and rewrite `age-gate.test.tsx` for the new behaviour (also fixes the e2e fixture's stale gate key).

**Acceptance**
- First visit on mobile and desktop shows the blurred site, the card and 4 flags.
- Enter is impossible without a language and "Yes".
- The chosen language is applied.
- The cookie banner appears only after the gate.

---

## Phase 3: Header and home page

### NX-09 · Header: hamburger left, logo center, search and cart right
> *"cambiar el orden de la barrita superior de la web, logo en el centro, barrita en la izquierda y búsqueda y carrito a la derecha" (optima-labs.eu)*

**Current state** (`apps/storefront/src/components/header.tsx`):
- Logo on the left.
- Inline nav (Products, Packs, Análisis COA, FAQ, Blog, Contact) with the language switcher and account in `nav__util`.
- Search and cart in `header__cta`.
- The menu button shows on mobile only.
- The marquee topbar sits above.

**Tasks**
- [x] Three-column layout `1fr auto 1fr`: **[☰ menu] [logo, truly centered] [🔍 search, 🛒 cart]**, on every screen size.
- [x] Menu drawer sliding in from the left (`menu-drawer.tsx`): pages, categories (from the layout, bundles excluded), the 4 languages with flags, and sign-in/account. Focus trap, Escape, inert page and scroll lock through the shared `useModalDialog` hook, like the cart drawer.
- [x] Search opens as a full-width bar under the header (16px text so iOS doesn't zoom).
- [x] Cart: icon plus count badge, still a real `/cart` link that opens the drawer. Text label dropped.
- [x] **Q9:** *default taken* — hamburger on desktop too (the client's wording, and what keeps the logo centred), account inside the drawer. A desktop link row can be added under the bar if he wants it.
- [x] Sticky header (unchanged). Marquee topbar kept.
- [x] Update `header.test.tsx` (layout order, drawer, languages, categories). The e2e specs don't touch the header nav.

**Acceptance**
- At 360 px and 1440 px the logo is centered, the menu is on the left, and search and cart are on the right.
- Nothing overlaps, and every nav destination is reachable from the drawer.

---

### NX-10 · Home page: new section order (client sketch)
> *"poner esta distribución en el front de la web, guíate por la distribución que tiene optima-labs.eu ahora"*

**Reference:** `assets/02-home-layout-sketch.jpg`.

**Target order**

| # | Section | Item |
|---|---|---|
| 1 | Full-width banner with **"View catalog"** and **"View certificates"** buttons | NX-11 |
| 2 | Trust strip (purity, shipping…), joined to the banner (sketch: *"unificado"*) | NX-12 |
| 3 | Featured products: 8 products, clear CTA, in admin order, no bundles or categories | NX-13 |
| 4 | Categories: well ordered, good design | NX-14 |
| 5 | Certificates | NX-15 |
| 6 | Join the Telegram community (like Optima's) | NX-16 |
| 7 | Footer | NX-17 |

**Current state:** `apps/storefront/src/app/[locale]/page.tsx` renders, in order: hero, category chips, vial rail, stats, best sellers carousel, manifesto/compare, why Nexum (6 reasons), how it works (3 steps), COA, bundles/stacks, latest blog posts, FAQ, final CTA.

**Tasks**
- [x] **Q10:** *default taken* — every section missing from the sketch is removed: vial rail, stats, manifesto/compare, why Nexum, how it works, bundles/stacks, blog, FAQ, final CTA. Optima still keeps stacks, blog, FAQ and newsletter; the sketch doesn't. Git history has all of them if any is wanted back.
- [x] Rebuild `page.tsx` in the order above (sections carry `data-testid` `home-banner`, `home-trust`, `home-featured`, `home-categories`, `home-coa`, `home-telegram`). Each read is independent (`Promise.allSettled`): a failed read hides its own section, never the page.
- [x] Delete what is no longer used: `components/home/{vial,vial-rail,best-sellers-carousel,home-faq}` (+ tests), `components/blog/blog-carousel.tsx`, the e2e `blog-carousel.spec.ts`, `public/hero-image*.png`, `public/carousel/`. The `home` message namespace is rewritten in all 4 locales.
- [x] Update `home-page.test.tsx` (section order, banner, trust strip, featured wiring, categories, certificates, Telegram, independent failure) and add `lib/home.test.ts`. The two e2e home smoke tests now look for the banner headline.
- [ ] *Follow-up (not blocking):* `globals.css` still holds the old home rules (`.hero__grid`, `.vial*`, `.stats*`, `.compare*`, `.steps*`…). Remove them once the new page is approved, after checking nothing else uses them.

**Acceptance:** the home page matches the sketch order on mobile and desktop, with no leftover sections.

---

### NX-11 · Full-width hero banner with live text
> *"poner banner en la web que ocupe todo el banner, SIN COSTADOS LATERALES y texto encima … ponlo en letra, así cuando se traduzca se traduzca el banner también, que se vea bien en móvil y ordenador, es importante el móvil"*

**Assets**
- `assets/03-banner-clean.png` (1672×941, no text). This is the image to use.
- `assets/04-banner-text-mockup.png` is the **typography reference only**. Don't use it as an image: the text must be real HTML so it can be translated.

**Text (en)**
- **PREMIUM PEPTIDES ACROSS EUROPE** (heavy, uppercase, navy)
- A thin divider line with a small notch in the middle
- *Precision, purity and uncompromising standards.*
- **Quality you can trust.** (bold)
- Buttons from the sketch: **View catalog** (`/products`) and **View certificates** (`/coa`)

**Tasks**
- [x] Full-bleed section at 100vw with no `.wrap` side margins (`.hero-banner`). The old `hero__grid` (`/hero-image.png`, pill, RUO note) is gone.
- [x] Desktop (≥900 px): text sits on the left over the light sky, vials on the right.
- [x] **Mobile (priority):** art direction through `<picture>` + `getImageProps`: phones get `public/banner/hero-mobile.jpg`, a crop of the vials alone (1072×941), with the text ABOVE the image on a sky gradient, so it never covers the vials. Text sizes with `clamp()`, buttons full width and stacked.
- [x] Font: **Montserrat 800** via `next/font` (`--font-banner`), used only for the banner headline.
- [x] Copy in all 4 locales. *Check by eye* that the French and Dutch headlines wrap well at 360 px.
- [x] Performance: `priority` image, `sizes="100vw"`, the optimiser's default quality (a custom one needs `images.qualities` from Next 16), WebP (AVIF is not enabled site-wide). *Measure LCP after deploy* (Lighthouse mobile).
- [x] **Q11:** *default taken* — built from the 1672 px PDF copy with our own phone crop. A ≥2560 px source and a purpose-made vertical version are still welcome; dropping them in `public/banner/` is the whole change.

**Acceptance**
- Edge-to-edge on every screen.
- The text is selectable and changes with the language.
- Readable at 360 px with no overlap on the vials.
- Lighthouse mobile: LCP is good.

---

### NX-12 · Trust strip under the banner
> *"después de banner poner estas 4 cosas con sus correspondientes iconos, los títulos de arriba en azul y lo de abajo en gris o negro, como case-peptides.com"*

**Reference:** `assets/08-trust-strip-reference-case-peptides.jpg`.

| Icon | Title (blue) | Subtitle (grey/black) |
|---|---|---|
| ⚗️ flask | Purity greater than 99% | Tested by a third party |
| 🚚 truck | Fast shipping | Same-day dispatch |
| ✔️ badge | 18,000+ Orders Completed | Trusted by thousands of customers. |
| 📦 package/pin | Discreet Shipping & Order Tracking | We ship throughout Europe. |

**Tasks**
- [x] Section attached directly under the banner, no gap (`.trust-strip`).
- [x] Layout: 4 columns on desktop, a **2×2 grid on mobile**, with hairline dividers.
- [x] Line icons in the brand blue, titles blue, subtitles grey.
- [x] Copy in all 4 locales (`home.trust`).
- [x] **Q12:** *default taken* — white background (the written request and the case-peptides reference). A black version is one CSS rule.
- [x] **Q13:** *default taken* — the client's copy is used as given ("Same-day dispatch", "18,000+ orders"). ⚠️ **Still to confirm:** the FAQ and shipping policy promise **24–48 h**, so the two now disagree, and 18,000+ is a factual claim to consumers. Both must be confirmed before launch.

**Acceptance:** four items with icons, correct colours, 2×2 on mobile, translated, and consistent with the shipping policy.

---

### NX-13 · Featured products
> Sketch: *"PRODUCTOS DESTACADOS: que salgan productos por el orden que los tengo en el panel → 8 productos (clear CTA) → no bundles o categorías"*

**Current state**
- The home page fetches `sort: "best_selling"` and takes 8 (`BEST_SELLERS_COUNT`) into a carousel.
- The admin already has **Products → Reorder** (`apps/dashboard/src/app/[locale]/(admin)/admin/products/reorder`), which writes `Product.sortOrder`.
- The `"manual"` product sort already exists in `productSortSchema`.

**Tasks**
- [x] Fetch with `sort: "manual"`, `kind: "SIMPLE"`, `limit: 8`; `selectFeaturedProducts` (`lib/home.ts`) also drops any PACK defensively and caps at 8.
- [x] Layout: the shared `ProductGrid` (no filters) — 2 columns on mobile, 4 on desktop, so all 8 are visible. (Tablets, 640–1023 px, get the grid's 3 columns.)
- [x] Each card already carries the `QuickAddButton` CTA. **"View all products"** button under the grid.
- [ ] Cards show the quantity discount line (NX-18) and, if approved, ratings (NX-19) — comes with those items.

**Acceptance:** changing the order in the admin's Reorder page changes the order on the home page after revalidation (≤60 s), and no bundles appear.

---

### NX-14 · Categories section
> Sketch: *"CATEGORÍAS (bien ordenadas, con buen diseño)"*, like Optima's 7 image tiles.

**Current state:** categories are shown as small text chips. `Category` has `name` and `sortOrder`, and the admin can already reorder categories, but there is **no image field**.

**Tasks**
- [x] **Q14:** *default taken* — designed tiles without images (number, name, product count, arrow), so no schema change. If the client sends images, the image field below is the next step.
- [ ] *Only if images arrive:* add `imageId` to `Category` (Prisma migration plus the contracts), with upload in the admin categories page (reuse `media-uploader.tsx`).
- [x] Home section: a tile grid in the API's `sortOrder`, only categories with products, `bundles` excluded (`selectHomeCategories`). Each tile links to `/products?category=…`. Mobile: 2-column grid.
- [x] Section title and the product count (ICU plural) in all 4 locales.

**Acceptance:** the tiles follow the admin order and look good at 360 px.

---

### NX-15 · Certificates section
> Sketch: *"CERTIFICADOS"*

**Current state:** the home `data-testid="home-coa"` section shows 3 `CertificateCard`s from `fetchCertificates()`.

**Tasks**
- [x] Redesigned like Optima: a three-point explainer (**Identity · Purity · Concentration**), then a swipeable, keyboard-scrollable rail (scroll-snap) of compact certificate cards, which still open the in-page COA viewer, then a **"View all certificates"** link to `/coa`.
- [x] Shows up to 8 certificates instead of 3.
- [x] Copy in all 4 locales.

**Acceptance:** the carousel swipes on mobile, the cards open the COA viewer, and the link works.

---

### NX-16 · "Join our Telegram community" block
> Sketch: *"ÚNETE A LA COMUNIDAD DE TELEGRAM (como el de Optima)"*

**Optima's block:** a title, a short text, 4 bullets (previews and new arrivals, restock alerts, no spam, direct support) and a **"Join the channel"** button.

**Tasks**
- [x] A section with the Telegram icon, title, text, 4 bullets and a **"Join the channel"** button to `https://t.me/nexumlabsgroup`. The link now lives in one place, `lib/social.ts`, shared with the footer (as does the icon, `components/icon-telegram.tsx`).
- [x] **Q15:** *default taken* — the footer's existing link and Optima's four points, reworded for Nexum.
- [x] Copy in all 4 locales. On mobile the button is full width.

**Acceptance:** the block renders in all locales and the button opens Telegram (the app on mobile).

---

### NX-17 · Footer: brand icon and description text 🎥
> *"abajo en el footer poner el favicon también y el texto como de optima, en el video te lo digo."*

**Reference:** `assets/07-footer-reference-optima.jpg`. The client circled Optima's round brand icon and the description under it.

**Tasks**
- [ ] 🎥 Watch the video for the exact details. *We don't have it — built from the circled reference image. Revisit if the video says otherwise.*
- [x] Footer brand block: the **favicon mark** (`/icon-192.png`, shown at 56 px) in place of the wide logo, then a description in the style of Optima's, reworded rather than copied: *"Nexum Labs supplies peptides intended solely for scientific research: every batch is independently tested and held to strict standards of purity, quality and traceability."* (`footer.blurb`, all 4 locales). Wording still to be confirmed by the client.
- [x] Telegram card, social icons and link columns kept. The COA link already reads "Certificates" (NX-03).
- [x] Mobile layout unchanged (the brand block already spans the full width under 1100 px). *Check by eye on a phone.*
- [x] `footer.test.tsx`: the mark and the description.

**Acceptance:** the footer matches the reference on mobile and desktop in all 4 locales.

---

## Phase 4: Conversion

### NX-18 · Quantity discount up to 3 units, on cards and product page 🎥
> *"añade lo de descuento por cantidad solo hasta tres productos, y que salga como te he dicho en el video en el front y en la página de producto como pepnova.uk"*

**Current state**
- Volume pricing is per variant (`ProductVariantPriceTier`) and generated from the stack-discount schedule in `libs/contracts/src/lib/catalog.ts`.
- `STACK_DISCOUNT_SCHEDULE` is currently 2 units −10%, 3 units −15%, **5 units −30%, 10 units −40%**.
- The "Best price" badge is pinned to **5** (`STACK_DISCOUNT_BEST_PRICE_QUANTITY`).
- The product page shows the tiers in `price-tier-picker.tsx` ("Stock up and save"). Product cards don't show the discount.

**Tasks**
- [ ] 🎥 Watch the video. *We don't have it.* pepnova.uk was checked on a 375 px viewport instead: a "⚡ BUNDLE & SAVE" box with "Buy 2" / "Buy 3" rows (price each, total, saving) on both the cards and the product page, under the price.
- [x] **Q16:** *default taken* — **units of the same product** (per cart line, how it already works), −10% at 2 and −15% at 3 (unchanged). If the client means any 3 products mixed, that is a cart-level discount — a bigger change to re-estimate.
- [x] Schedule trimmed to 2 and 3 units (`STACK_DISCOUNT_SCHEDULE`); "Best price" pinned to 3 (`STACK_DISCOUNT_BEST_PRICE_QUANTITY`). A 4th unit and beyond keep the 3-unit price.
- [x] Data migration `20261101130000_cap_price_tiers_at_three`: deletes every stored tier with `minQuantity > 3` (stack-discount 5/10 rows and any manual tier above 3). Data only, no schema change.
- [x] Admin input capped at 3: `priceTierInputSchema` / `MAX_PRICE_TIER_QUANTITY` in contracts (create shape and the API's variant update DTO), the dashboard form refuses a quantity above 3 with a clear message, and "Add tier" disappears once tiers at 2 and 3 exist. The RESPONSE schema is deliberately left uncapped so a not-yet-migrated row cannot break a product during the deploy.
- [x] Product page: the tier picker restyled as pepnova-style rows (`price-tier-picker.tsx`): "2×" chip, units, price each, struck full price, total, "Save X%", best-price badge; clicking a row sets the quantity. It sits under the variant picker and above add-ons, the stepper and Add to cart.
- [x] Product cards (home and catalog): a compact "Buy more, save more" box with the 2× and 3× price each and saving (`product-card.tsx`). Card and page share one derivation (`lib/catalog/volume.ts`), built from the same tier rows the cart charges.
- [x] Cart and checkout: untouched — they already resolve through `resolveUnitPrice` on the stored tiers, so totals match what is shown. The coupon-vs-volume rule (`volumeDiscountActive`) is unchanged.
- [x] Copy: the admin's schedule note now reads "2 units −10% · 3 units −15% (Best price)". The storefront FAQ and legal texts don't mention the 5/10 tiers, so nothing else to change. Tier heading renamed "Buy more, save more" in all 4 locales.

**Acceptance:** tiers stop at 3 units, the discount is visible on the cards and on the product page, and cart totals match what is displayed.

---

### NX-19 · Star ratings and reviews ⚠️ 🎥
> *"poniendo las reseñas arriba de cada producto, 5 estrellas y random reseñas muchas 500, 459, 783, etc…"*

**Current state:** no reviews feature exists (no model, no contract, no UI).

**⚠️ Needs a client decision before any work (Q17).** Showing invented star ratings or made-up review counts as if they came from customers is a **banned practice in the EU**: Unfair Commercial Practices Directive, Annex I, points 23b–23c, added by the Omnibus Directive (EU) 2019/2161. The shop sells across the EU, and fines can reach 4% of annual turnover. The same rules require telling shoppers how reviews are verified.

**Recommended alternative:** real, verified reviews. With 18,000+ past orders (if accurate), collecting genuine ones should be quick.

**Tasks (verified-reviews version)**
- [ ] `ProductReview` model: product, order line, customer, rating 1–5, text, locale, status (pending/approved/hidden), `verifiedPurchase`. Migration and contracts.
- [ ] A review-request email N days after delivery (outbox job), with a signed link to a review form. Only real buyers can review.
- [ ] Optional one-time campaign emailing past customers for reviews, and import of existing **genuine** reviews (e.g. Telegram testimonials, with permission).
- [ ] Admin moderation page: approve/hide, plus an optional reply.
- [ ] Storefront: stars and count **above the product name** on cards and on the product page, shown only when the product has approved reviews. A review list on the product page. A disclosure line, *"Reviews from verified purchases"*.
- [ ] Add `aggregateRating` to `product-json-ld.tsx` for Google review stars.

**Acceptance:** stars and counts reflect real approved reviews, and verification is disclosed.

---

## Phase 5: Admin analytics

### NX-20 · Sales and clicks by source (TikTok, Instagram, Facebook, Organic SEO)
> *"DENTRO DE LA WEB: poner un apartado donde ponga tiktok, instagram, facebook, orgánico SEO, y que dé datos de ventas generadas de cada fuente y los clicks en cada día o fechas."*

**Reference:** `assets/09-source-analytics-reference-optima.jpg` (Optima's admin on a phone). Each source gets a card with spend, clicks, visitors, carts (% of visitors), orders (% of carts), net revenue, cost per order and revenue per € spent.

**Current state**
- The admin Analytics page (`apps/dashboard/src/app/[locale]/(admin)/admin/analytics/page.tsx`) only embeds the Umami share link (`UMAMI_SHARE_URL`).
- Umami (cookieless) runs on the storefront.
- Orders store `adAttribution` (fbclid/ttclid plus user agent, consented only), but **no source, UTM or referrer** is stored, and nothing reports by source.

**Tasks**
- [x] **Source capture (storefront)** — `lib/analytics/traffic.ts`: on each new landing (not a reload, not a hop from our own systems — the shop's domain and its subdomains such as the dashboard, the account origin, the Whop payment page — and not a known crawler) it reads `utm_source`/`utm_medium`/`utm_campaign`, WHICH click id was present (gclid / fbclid / ttclid — the kind, never the id), the referring HOST and the landing PATH (never the query string). **Consent:** the anonymous visit count needs none (no identifier, nothing stored); attaching the source to an ORDER, and keeping it on the device (session + 30 days), happen only after the cookie banner's "accept" — the same rule as the ad ids. Until then the landing lives only in memory; rejecting deletes every copy. A direct landing never overwrites a remembered source.
- [x] **One classifier** in `libs/contracts` (`classifyTrafficSource`, `traffic.ts`): UTM tags first, then the referring host (tiktok.com → TikTok, instagram.com → Instagram, facebook.com / fb.com / messenger.com → Facebook, t.me / telegram.org → Telegram, webmail → Email, Google/Bing/DuckDuckGo/Yahoo/… → Organic search, or Paid search with a gclid), then click ids, then Referral; nothing → Direct. The API classifies — the browser never names its own source.
- [x] **Store the source on the order** at checkout: `trafficSource` (Postgres enum) plus `utmSource`, `utmMedium`, `utmCampaign`, `referrerHost`, `landingPath`. Migration `20261101140000_traffic_sources`; checkout contract field `traffic` (nullable, defaulted).
- [x] **Clicks/visits per source per day:** *deviation from the recommendation above* — Option **B**, a first-party anonymous counter (`traffic_visit_daily`: day, source, count; no visitor id, IP or user agent), fed by `POST /v1/visits` from the browser (throttled per IP). Reason: Umami buckets referrers by its own rules, so its "Instagram" and the orders' "Instagram" would never quite match, and its API needs credentials and a version we can't test against. One classifier for visits and orders makes "visits → orders" a like-for-like ratio. Umami stays available in the other tab.
- [x] **API:** `GET /v1/admin/analytics/traffic-sources?from&to&currency` (STAFF/ADMIN; the same window schema as the overview metrics): per source visits, checkouts started, paid orders and net revenue (same revenue rule as the overview: paid/fulfilled/shipped/delivered/refunded, minus refunds), a daily series, and the unattributed remainder. Contracts in `libs/contracts/src/lib/traffic.ts`. Days are UTC, like the overview's revenue series.
- [x] **Dashboard page "Ventas por fuente"** at `/admin/analytics/sources`, with tabs on both Analytics views:
  - Presets 7 / 30 / 90 days plus exact dates.
  - Totals (visits, paid orders, net revenue, conversion), then one card per source — TikTok, Instagram, Facebook and Organic search always, other sources (Paid search, Telegram, Email, Other websites, Direct) once they have activity — with visits, checkouts, orders, revenue, conversion and average order.
  - Day by day: one row per day (zero-filled), with a visits bar, orders and revenue; filter by source.
  - Phone-first: cards stack, the source filter scrolls sideways, the table has four columns.
- [x] **UTM guide for the client:** `UTM-GUIDE.md` (Spanish, ready to send) and the same examples in a card on the page.
- [x] **Q18:** *default taken* — no ad spend / CPA / ROAS (needs Meta and TikTok Ads API access); sources shown: the 4 named plus Paid search, Telegram, Email, Other websites and Direct.
- [ ] *Follow-up:* show an order's source on the admin order detail page (the columns are there; not displayed yet).
- [x] **Independent review fixes:** own-system hops (dashboard "back to the shop", the Whop return) no longer count as new landings or overwrite the source; order attribution is consent-gated (above); unattributed orders are in the daily series (source null) so "all sources" days add up to the totals; Google sub-sites (`docs.`, `accounts.`) are referrals, not search, and Android app referrers are read (Gmail app → Email, Instagram/TikTok/Facebook/Telegram apps → their source); the checkout body omits a null `traffic`, so an older API does not 400 when there is nothing to send; the visit throttle is 120/min (if the API sits behind a proxy every visitor shares one key — **check whether it does**); the dashboard's mirror of the variant-update schema has the 3-unit cap too.

**Acceptance**
- For a date range the admin shows, per source, clicks per day, orders and revenue.
- A test order made through a `?utm_source=tiktok` link is counted under TikTok.

**Note:** historical orders have no source, so the data starts on the day this ships.

---

## Phase 6: QA and release

### NX-21 · Mobile-first QA and release
- [ ] Real devices: iPhone Safari and Android Chrome at 360/390/414 px. Cover the age gate, header and drawer, banner, trust strip, product grid, product page, cart and checkout.
- [ ] Lighthouse mobile ≥ 90 performance on the home and product pages. The banner is the LCP element.
- [x] All 4 locales: no missing keys — both apps' catalogue tests pass (key parity with Spanish; every literal key the dashboard reads resolves). *Still check by eye* that French/Dutch text doesn't overflow buttons or the banner.
- [ ] `pnpm affected` (typecheck, lint, test, build) is green, and e2e specs are updated. **Partly verified in the build environment:**
  - Typecheck: clean for contracts, storefront, storefront-e2e, dashboard and API (the API against a Prisma client generated from the current schema).
  - Tests: Vitest itself can't run there (its bundler binaries are macOS builds), so the suites were run through a stand-in harness using Vitest's own matcher and spy packages. **Storefront and libs:** 106 of 108 files pass. **Dashboard:** 136 of 136. **API:** 147 of 152 — the other 5 load a native PDF renderer built for macOS and couldn't start there. A throwaway Nest DI check of the new TrafficModule passed.
  - The run caught and fixed: 3 tests made stale by this work (NX-05 English default, NX-06 Dutch, NX-18 tier count) and ~10 that were already failing before this branch (French added in October, `TERMS_VERSION` 2026-10, the card's REF line removed, a fixture missing `priceTiers`, the Instagram QR share token). It also exposed a real gap: new categories were machine-translated to en/fr but not nl — fixed.
  - **Not fixed (pre-existing, outside this work):** 2 `cart-provider.test.tsx` cases still expect a referral code to REPLACE the cart's code, while the code now stacks it as a second code. Needs the owner of that change to decide which is right.
  - An independent review of NX-18 and NX-20 (by an agent that had not seen the work) found nothing wrong in the pricing change and eight issues in the traffic-source work; all eight are fixed (see NX-20).
  - **Not verified:** `use-free-shipping-threshold.test.tsx` (needs `vi.resetModules`, which the harness can't do), ESLint, `next build` and the Playwright e2e suite. Run `pnpm affected` and `pnpm e2e` on a Mac before merging.
- [ ] Tracking: GTM Preview works, and there are no Meta/TikTok requests.
- [x] Client update doc: `docs/actualizacion-cliente-2026-11-01.md` (Spanish) — what's done, the defaults to confirm, and what's pending.

---

## Open questions for the client

| # | Item | Question | Answer |
|---|---|---|---|
| Q1 | NX-01 | Remove only the browser pixels, or also the **server-side** Meta/TikTok purchase reporting? | *Default taken:* browser pixels removed; server-side code kept but switched off by unsetting its env vars. |
| Q2 | NX-02 | Will GA4 be configured **inside GTM**? If yes, the direct GA tag is removed to avoid double counting. Who manages the tags in GTM? | *Default taken:* both stay configurable by env. If GA4 goes into GTM, unset `NEXT_PUBLIC_GA_MEASUREMENT_ID` — no code change needed. |
| Q3 | NX-03 | Also change the URL `/coa` to `/certificates` (with a redirect)? | *Default taken:* URL unchanged. |
| Q4 | NX-05 | Should visitors with a Spanish/French/Dutch browser be auto-redirected to their language, or should everyone land in English and choose in the age gate? | *Default taken:* everyone lands in English and chooses in the gate; their choice is remembered. Reverting is one line in `apps/storefront/src/middleware.ts`. |
| Q5 | NX-05 | Does the admin panel stay in Spanish? | *Default taken:* yes for operators with a Spanish browser (detection kept in the dashboard); `/es/admin` always works. |
| Q6 | NX-06 | Who reviews the Dutch legal texts (terms, privacy, returns)? | *Translated by machine;* still needs a human review before launch. |
| Q7 | NX-04/07 | Logo and favicon as vector (SVG/AI/PDF), plus a white logo version for dark backgrounds? | *Worked from the PNGs;* a vector is still welcome. |
| Q8 | NX-08 | Label "DUTCH" or "NEDERLANDS"? Should returning visitors see the new gate once? | *Default taken:* "DUTCH" as written by the client; yes, everyone sees the new gate once. |
| Q9 | NX-09 | Desktop: hamburger only, or nav links too? Where does the account/sign-in go? | *Default taken:* hamburger everywhere; account in the drawer. |
| Q10 | NX-10 | Remove every home section not in the sketch (stats, why us, how it works, stacks, blog, FAQ, final CTA)? | *Default taken:* all removed, as in the sketch. |
| Q11 | NX-11 | Banner in higher resolution (≥2560 px) plus a vertical mobile version without text? | *Default taken:* built from the PDF copy with our own phone crop; better sources still welcome. |
| Q12 | NX-12 | Trust strip background black (sketch note) or white (case-peptides)? | *Default taken:* white. |
| Q13 | NX-12 | "Same-day dispatch" or "24–48 h" (the current copy)? Is "18,000+ orders" accurate? | *Client's copy used as given.* ⚠️ Still needs an answer: FAQ/shipping policy say 24–48 h. |
| Q14 | NX-14 | One image per category from the client, or designed icon tiles? | *Default taken:* designed tiles, no images. |
| Q15 | NX-16 | Telegram link and the 4 bullet points? | *Default taken:* the footer's link; Optima's four points reworded. |
| Q16 | NX-18 | Discount on the same product (2–3 units) or on any 3 products mixed? Percentages for 2 and 3? | *Default taken:* same product, −10% at 2, −15% at 3. |
| Q17 | NX-19 | OK to build **real verified reviews** instead of random counts (EU legal risk)? Any genuine reviews to import? | |
| Q18 | NX-20 | Ad spend/ROAS needed too (requires Meta/TikTok Ads API)? Which sources beyond the 4? | *Default taken:* no spend/ROAS; extra sources: Paid search, Telegram, Email, Other websites, Direct. |
| Q20 | NX-01/02/20 | The privacy policy says the site uses no measurement cookies or ad trackers, which is untrue with GA/GTM. Who rewrites that section? It should also mention the traffic-source measurement (NX-20: session storage always, a 30-day copy only with consent, no identifiers). | |
| 🎥 | NX-17/18/19 | **We need the client's video** for the footer, the discount presentation and the reviews placement. | |

---

## Assets from the PDF

| File | What it is | Used in |
|---|---|---|
| `assets/01-age-gate-reference-mypept.jpg` | mypept.eu age gate | NX-08 |
| `assets/02-home-layout-sketch.jpg` | Client's hand-drawn home layout | NX-10 to NX-17 |
| `assets/03-banner-clean.png` | Banner image without text (**the one to use**) | NX-11 |
| `assets/04-banner-text-mockup.png` | Banner with text (typography reference only) | NX-11 |
| `assets/05-favicon-source.png` | Favicon/icon (white background) | NX-04, NX-17 |
| `assets/06-logo-new.png` | New logo (white background) | NX-07 |
| `assets/07-footer-reference-optima.jpg` | Optima footer, with icon and text circled | NX-17 |
| `assets/08-trust-strip-reference-case-peptides.jpg` | case-peptides trust strip (mobile) | NX-12 |
| `assets/09-source-analytics-reference-optima.jpg` | Optima admin per-source analytics (mobile) | NX-20 |

---

## Deploy checklist

Steps outside the code that items need before or after they go live. Tick them when done on the server.

- [ ] **Run the full test suite** before merging: `pnpm affected` (typecheck, lint, test, build). These commits were typechecked, but Vitest, ESLint and the Next build could not run in the environment that wrote them.
- [ ] NX-01 · Remove `NEXT_PUBLIC_META_PIXEL_ID` and `NEXT_PUBLIC_TIKTOK_PIXEL_ID` from the storefront build args in Dokploy.
- [ ] NX-05 · Content audit against production: find products, categories and blog posts with no English text and translate them with DeepL from the admin.
- [ ] NX-05 · After deploy, check Google Search Console: Spanish URLs moved from `/…` to `/es/…`. The sitemap and hreflang already say so; no manual redirects are needed, but watch for crawl errors in the first weeks.
- [ ] NX-06 · Run the migration `20261101120000_add_dutch_locale` (`pnpm db:deploy`) **before** deploying the API, and `pnpm db:generate` locally so the Prisma client knows `nl`.
- [ ] NX-06 · Translate existing products, categories and blog posts into Dutch from the admin (DeepL).
- [ ] NX-06 · Have the Dutch legal pages reviewed.
- [x] NX-02 · Set the storefront build arg `NEXT_PUBLIC_GTM_ID=GTM-KCDK35KC` in Dokploy and rebuild (2026-11-01; the client switched from `GTM-MHVFNRGS` to this container). Still to do: check with GTM Preview / Tag Assistant.
- [ ] NX-02 · If GA4 is configured inside GTM, remove `NEXT_PUBLIC_GA_MEASUREMENT_ID` from the build args (otherwise page views double).
- [ ] NX-18 · Run the migration `20261101130000_cap_price_tiers_at_three` with the API deploy (`pnpm db:deploy`). It only deletes rows, so old and new code both work with it; if anyone saves a stack-discount product between the migration and the new API going live, save it again afterwards.
- [ ] NX-20 · **Deploy the API before the storefront.** The migration `20261101140000_traffic_sources` runs with the API; the new storefront sends `traffic` at checkout, which an OLD API's strict schema would refuse with a 400. (Visits posted to an old API just 404, harmlessly.)
- [ ] NX-20 · Send the client `UTM-GUIDE.md` and ask him to update his Instagram, TikTok, Facebook and Telegram links.
- [ ] NX-12 · Get Q13 answered (same-day vs 24–48 h; 18,000+ orders) and align the FAQ and shipping policy before launch.
- [ ] NX-11 · Run Lighthouse mobile on the new home and check LCP < 2.5 s.
- [ ] NX-01 · Unset `META_PIXEL_ID`, `META_CAPI_ACCESS_TOKEN`, `TIKTOK_PIXEL_ID`, `TIKTOK_EVENTS_ACCESS_TOKEN` on the API (unless Q1 says keep server-side reporting).
- [ ] SEO · Set `INDEXNOW_KEY` (runtime env, any 32 letters/digits) on the storefront in Dokploy. After each storefront deploy run `INDEXNOW_KEY=<same key> pnpm indexnow:submit https://nexumlabs.eu`.
- [ ] SEO · Submit `https://nexumlabs.eu/sitemap.xml` in Google Search Console and Bing Webmaster Tools after the SEO deploy.

---

## Changelog

| Date | Change |
|---|---|
| 2026-11-01 | Roadmap created from the client PDF (15 requests → 22 items). |
| 2026-11-01 | Removed the GitHub repository handover item (not needed); QA renumbered to NX-21 / Phase 6. |
| 2026-11-01 | NX-01 → NX-18 and NX-20 implemented on `feat/client-feedback-2026-11` (one commit per item or group); NX-19 blocked on Q17. |
| 2026-11-01 | NX-21: typecheck and test runs in the build environment; stale tests fixed; client update doc written. |
| 2026-11-01 | NX-02: GTM moved to Google Consent Mode v2 advanced (container on every page, consent denied until "accept"), and the container changed to `GTM-KCDK35KC` at the client's request. |
