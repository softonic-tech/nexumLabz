-- The certificate's own details (sample, lot, purity, laboratory, verification
-- key) for the storefront's certificates page. Nullable: no backfill.
ALTER TABLE "product" ADD COLUMN "coaDetails" JSONB;
