import { Module } from "@nestjs/common";

/**
 * StripeWebhookModule — PLACEHOLDER.
 *
 * OWNS: Raw-body signature verification, event dedupe inside the state transaction, ACK in <1s.
 *
 * Empty but importable, so AppModule's composition is complete and reviewable
 * from day one and later agents add controllers/providers here rather than
 * inventing a parallel structure. Filled in one module per commit (spec R6).
 */
@Module({})
export class StripeWebhookModule {}
