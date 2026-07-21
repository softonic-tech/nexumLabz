import { Module } from "@nestjs/common";

/**
 * RefundsModule — PLACEHOLDER.
 *
 * OWNS: Partial and repeated refunds. Local state transitions on the webhook, not the API response.
 *
 * Empty but importable, so AppModule's composition is complete and reviewable
 * from day one and later agents add controllers/providers here rather than
 * inventing a parallel structure. Filled in one module per commit (spec R6).
 */
@Module({})
export class RefundsModule {}
