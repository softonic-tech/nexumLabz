# api-e2e

Integration suites for `apps/api`. Shell only — populated by a later pass.

Per the architecture spec §12 these run supertest against a **real** Postgres
via `@testcontainers/postgresql`, with per-suite schema isolation,
`prisma migrate deploy`, and transactional rollback between tests.

Stripe and Email are bound to fakes from `@nexum/testing`. The Stripe fake must
include a **signed webhook event builder** so `stripe.webhooks.constructEvent`
signature verification is genuinely exercised rather than stubbed past — an
unsigned-payload test proves nothing about the endpoint that matters most.

Specs use the `*.spec.ts` suffix here (unit tests elsewhere use `*.test.ts`).
