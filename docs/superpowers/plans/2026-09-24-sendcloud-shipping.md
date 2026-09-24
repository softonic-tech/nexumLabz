# Sendcloud shipping — implementation plan

**Status:** 2026-09-24. Phase 0 (spike) done — results in spec §11a. **Spec (binding for this work):**
`docs/superpowers/specs/2026-09-24-sendcloud-shipping.md` — section numbers below refer to
it. Every phase is TDD (failing test → implementation → green), ends with
`pnpm nx run-many -t typecheck,lint` plus the affected projects' tests run **one at a
time**, and is its own commit.

**Blocking inputs:** D1 (account, plan, carriers, sender address) blocks Phases 4+ against
the real API; Phases 0–3 can proceed against a fake. D2/D3/D5 shape Phases 3, 5, 6.

---

## Phase 0 — Spike on the real account (half a day, no code merged)

With the client's keys, via curl/a scratch script — never committed:
1. `GET /addresses/sender-addresses` → record `SENDCLOUD_SENDER_ADDRESS_ID`.
2. G1: `POST /shipping-options` from ES to each of ES, PT, FR, DE, IT, NL, BE, IE with
   `functionalities.last_mile` ∈ {service_point, locker, home_delivery}, 500 g → table of
   `code`, carrier, `requirements` per country. This fills the rate mapping for Phase 1.
3. G2: `GET /service-points?country_code=ES&carrier_code=<x>&address_postal_code=50002`
   → confirm access on the plan and capture a real response as a test fixture.
4. G3: create one `sendcloud:letter` shipment, fetch its label, cancel it; check billing.
5. G4: `GET /parcels/statuses` → status code list for the §3.7 mapping.
6. Configure the panel webhook (URL + signature key) on the integration; send a test
   delivery to a request bin; capture the payload + signature as a fixture.

Output: fixtures under `apps/api/src/modules/fulfilment/__fixtures__/` (secrets redacted)
and an evidence note appended to spec §11.

## Phase 1 — Config, data model, rate mapping

- `libs/config`: `SENDCLOUD_*` keys (§3.8), all-or-none refinement, `SENDCLOUD_MODE`
  default `test`, transform to `config.sendcloud`; `.env.example` entries (env-example test
  enforces); not loggable. Tests: absent → `null`; partial → boot error; live requires
  explicit mode.
- Prisma migration (§4). Contracts: `shippingOptionSchema` + `deliveryType`,
  `carrierName`, `transitDaysMin/Max` (with `.default()`s for the clients-first rollout —
  see the Dokploy memory on strict schemas); `ShipmentStatus` additions; order DTO gains
  `shippingMethod`, `servicePoint`, `shipments[]` (customer + admin).
- `ShippingService`/mapper/selector carry the new rate fields; internal-only fields
  (`sendcloudOptionCode`) stay off the public DTO (mapper test asserts it).
- Seed script `seed-shipping-sendcloud-<date>.ts` setting `deliveryType`, `carrierCode`,
  `sendcloudOptionCode`, transit days per rate from the Phase 0 table (nx target, like the
  09-24 one).
- Orders mapper finally includes shipments + shipping method (customer page already
  renders them — C5).

## Phase 2 — `SendcloudClient` (fulfilment module)

- `apps/api/src/modules/fulfilment/sendcloud/sendcloud.client.ts`: `fetch`-based, Basic
  auth, v3 base, JSON:API error → `SendcloudError`, retry (429/503, jittered, max 3),
  request timeout, zod schemas for exactly the fields we read (service points, shipment
  announce, shipment get, tracking, cancel, label download as bytes).
- `NotConfiguredSendcloudClient` bound when `config.sendcloud` is null (DeepL pattern).
- Tests against the Phase 0 fixtures via a stubbed `fetch`; a tiny local fake HTTP server
  in `libs/testing` for api-e2e.

## Phase 3 — Pickup points at checkout (API + storefront)

API:
- `POST /v1/shipping/service-points` (§3.2): contract, controller (public, throttle bucket
  `shippingQuote`), service (rate → carrier, radius widen once, expire filter, 5-min cache,
  status mapping incl. 503 → `UNAVAILABLE`).
- Checkout (§3.3/§3.4): `servicePointId` in `createCheckoutSessionSchema`; phone +
  house number required (checkout-only refinement so the address book is unaffected, or
  schema change — decide in review); verification (get + carrier + country + expired +
  availability); new coded errors `SERVICE_POINT_REQUIRED`, `SERVICE_POINT_UNAVAILABLE`;
  order snapshot columns incl. `shippingRateId` and `parcelWeightGrams`.
- Tests: service unit tests per status; checkout unit tests for every refusal; api-e2e
  checkout with the fake Sendcloud.

Storefront:
- `lib/api/shipping.ts` `fetchServicePoints` (contract-parsed).
- `ServicePointPicker` client component under the selected method in `CheckoutForm`
  (§6): debounced load on postcode/country, radio list, grouped hours
  (`lib/shipping/opening-hours.ts`, pure + tested), all states, submit gating, reset on
  method/destination change.
- Phone + house-number fields; `CHECKOUT_ERROR_KEY` gains the new codes (total `Record`).
- Method card restyle (carrier · transit days).
- Tests: picker states, gating, hours grouping es/en; checkout-form submit payload.

**Shippable on its own:** customers pick a point; staff still create labels by hand from
the snapshot on the order detail.

## Phase 4 — Label creation (single order)

- Storage: server-side PUT helper on top of the SigV4 presigner (`labels/` prefix, §3.9);
  signed GET for downloads.
- `LabelService.createForOrder` (§3.5) incl. 409 reuse, 200-with-failure handling,
  test-mode `sendcloud:letter` override, FAILED shipments, order PAID → FULFILLING.
- `order-fulfilment` outbox handler (`{action:"create-label"}`), registered in
  `outbox.module.ts`; per-handler throttle ≤ 90 writes/min.
- `FulfilmentAdminController`: generate (single = bulk of one), label download (302),
  cancel, retry. STAFF/ADMIN guards, idempotency on POSTs.
- Update CLAUDE.md: `fulfilment` implemented, outbox now has three consumers.
- Tests: service (each branch), handler idempotency (re-delivery buys nothing), controller
  authz, api-e2e generate → shipment row + stored PDF.

## Phase 5 — Bulk generate + bulk print (dashboard)

- API: bulk generate accepts ≤ 100 ids, returns accepted/skipped with reasons (§3.6);
  `labels/print` merges stored PDFs with `pdf-lib` in request order (≤ 200 labels; streams
  `application/pdf`).
- Dashboard: `DataTable` row selection (generic, reusable), orders list actions + filters,
  result toast, order detail shipment card (download / cancel / retry), service point
  block; server actions + `lib/admin/api.ts`; es/en messages.
- Tests: skip rules, merge order, selection behaviour, action results.

## Phase 6 — Tracking (webhook + poll) and emails

- Raw-body mount for `/v1/webhooks/sendcloud` (`api-paths.ts` + `main.ts`, asserted in
  `app.module.test.ts`); HMAC verify (Resend pattern, 503 unconfigured); `ProviderEvent`
  dedupe; enqueue a `shipment-sync` outbox message (so the webhook answers fast and the
  sync retries on its own).
- `ShipmentSyncService.sync(shipmentId)`: re-read v3 state, map (§3.7, G4), apply order
  transitions through the existing `OrdersService` paths (SHIPPED / DELIVERED emails
  already exist), `AWAITING_PICKUP` + optional `ready-for-pickup` template (D6), admin
  alert on RETURNED/EXCEPTION.
- `ScheduledJobsRunner`: `shipment-sync-sweep` every 2 h for non-terminal Sendcloud
  shipments.
- `shipping-confirmation` payload gains the service point for pickup orders.
- Tests: signature (valid, tampered, missing), dedupe, out-of-order deliveries converge,
  unknown status never marks delivered, sweep selection, email dedupe per parcel; api-e2e
  full lifecycle.

## Phase 5b — Shipping zones and rates admin (spec §7a, decision D8)

- API `admin-shipping` controller/service: zones + rates CRUD (soft delete, one active zone
  per country, strict DTOs, STAFF/ADMIN), `sendcloud-options` helper proxy.
- Dashboard `/admin/shipping`: zones list + editor, rates table + editor with the Sendcloud
  mapping select, nav item, es/en messages.
- Seed `seed-shipping-sendcloud-2026-09-24.ts`: split IE into its own zone (UPS only),
  map InPost rates (national code in ES, international elsewhere), leave the DHL rate
  unmapped pending D2b.
- Tests: country-uniqueness, validation, authz; dashboard editors.

## Phase 7 — Rollout

1. Deploy order (per the Dokploy memory — response schemas gained fields with
   `.default()`s): migrate → **storefront + dashboard first** → API.
2. Set `SENDCLOUD_*` on the API with `SENDCLOUD_MODE=test`; run the Phase 1 seed; place a
   real checkout on production with a pickup point; generate a letter label; confirm the
   webhook reaches us.
3. Flip `SENDCLOUD_MODE=live`; generate the first real label for a real order; cancel it
   if it was a test.
4. Mark spec progress, update CLAUDE.md "What is left" and the fulfilment note.

## Estimate

Phase 0: done · 1: 1 d · 2: 1 d · 3: 2.5 d · 4: 1.5 d · 5: 2 d · 5b: 2 d · 6: 2 d ·
7: 0.5 d — about **12.5 working days**, Phases 3 and 5 being the UI-heavy ones.
