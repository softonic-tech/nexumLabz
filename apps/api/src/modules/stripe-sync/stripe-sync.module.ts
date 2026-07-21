import { Module } from "@nestjs/common";

/**
 * StripeSyncModule — PLACEHOLDER.
 *
 * OWNS: One-way outbound sync driven by the outbox. Stripe is a downstream replica, never truth.
 *
 * The catalog→Stripe outbox consumers themselves live with the sync service they
 * call (`payments/stripe-sync.outbox-handler.ts`) and are registered through
 * OutboxModule's `OUTBOX_HANDLERS`, so a product create/update actually reaches
 * Stripe. This module stays a thin placeholder until it grows an HTTP surface of
 * its own (e.g. the nightly reconcile trigger).
 */
@Module({})
export class StripeSyncModule {}
