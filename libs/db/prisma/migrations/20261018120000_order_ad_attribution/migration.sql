-- Consent-gated ad-platform ids for server-side conversion reporting.
-- Nullable: null means no marketing consent; no backfill.
ALTER TABLE "order" ADD COLUMN "adAttribution" JSONB;
