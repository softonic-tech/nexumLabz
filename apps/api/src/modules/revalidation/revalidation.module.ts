import { Module } from "@nestjs/common";

/**
 * RevalidationModule — PLACEHOLDER.
 *
 * OWNS: Signed-header storefront revalidation. Replaces the leaky ?secret= query param.
 *
 * Empty but importable, so AppModule's composition is complete and reviewable
 * from day one and later agents add controllers/providers here rather than
 * inventing a parallel structure. Filled in one module per commit (spec R6).
 */
@Module({})
export class RevalidationModule {}
