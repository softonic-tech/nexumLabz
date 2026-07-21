import { Module } from "@nestjs/common";

/**
 * ContactModule — PLACEHOLDER.
 *
 * OWNS: Contact form with rate limiting and bot protection. Replaces the unprotected WP endpoint.
 *
 * Empty but importable, so AppModule's composition is complete and reviewable
 * from day one and later agents add controllers/providers here rather than
 * inventing a parallel structure. Filled in one module per commit (spec R6).
 */
@Module({})
export class ContactModule {}
