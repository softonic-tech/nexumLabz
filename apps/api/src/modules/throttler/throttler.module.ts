import { Module } from "@nestjs/common";

/**
 * ThrottlerModule — PLACEHOLDER.
 *
 * OWNS: Postgres-backed rate limiting, so limits survive running more than one instance.
 *
 * Empty but importable, so AppModule's composition is complete and reviewable
 * from day one and later agents add controllers/providers here rather than
 * inventing a parallel structure. Filled in one module per commit (spec R6).
 */
@Module({})
export class ThrottlerModule {}
