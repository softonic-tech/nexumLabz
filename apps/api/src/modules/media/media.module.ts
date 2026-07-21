import { Module } from "@nestjs/common";

/**
 * MediaModule — PLACEHOLDER.
 *
 * OWNS: Direct-to-S3 signed uploads. Binaries never stream through this API.
 *
 * Empty but importable, so AppModule's composition is complete and reviewable
 * from day one and later agents add controllers/providers here rather than
 * inventing a parallel structure. Filled in one module per commit (spec R6).
 */
@Module({})
export class MediaModule {}
