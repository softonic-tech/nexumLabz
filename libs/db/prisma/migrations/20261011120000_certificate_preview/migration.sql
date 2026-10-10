-- Server-rendered first-page preview of a PDF certificate. Nullable: rendered
-- lazily on the first request, so no backfill.
ALTER TABLE "certificate" ADD COLUMN "previewObjectKey" VARCHAR(512);
