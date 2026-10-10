-- Standalone certificates of analysis (the storefront's "Análisis COA" page).
CREATE TABLE "certificate" (
    "id" UUID NOT NULL,
    "productId" UUID,
    "sample" VARCHAR(120) NOT NULL,
    "lotCode" VARCHAR(64),
    "purityPercent" DECIMAL(5,2),
    "laboratory" VARCHAR(80),
    "verificationKey" VARCHAR(64),
    "verificationUrl" VARCHAR(512),
    "fileObjectKey" VARCHAR(512),
    "fileContentType" VARCHAR(32),
    "published" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "certificate_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "certificate_published_sortOrder_idx" ON "certificate"("published", "sortOrder");
CREATE INDEX "certificate_productId_idx" ON "certificate"("productId");
ALTER TABLE "certificate" ADD CONSTRAINT "certificate_productId_fkey" FOREIGN KEY ("productId") REFERENCES "product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Carry over every product certificate the shop shows today, with the details
-- staff typed into product."coaDetails", so the page does not go empty. The
-- object key is shared with the product's own COA; objects are never deleted
-- (see ProductsService), so neither side can strand the other.
INSERT INTO "certificate" (
    "id", "productId", "sample", "lotCode", "purityPercent", "laboratory",
    "verificationKey", "fileObjectKey", "fileContentType", "published",
    "sortOrder", "createdAt", "updatedAt"
)
SELECT
    gen_random_uuid(),
    p."id",
    LEFT(COALESCE(
        NULLIF(p."coaDetails"->>'sample', ''),
        (SELECT t."name" FROM "product_translation" t WHERE t."productId" = p."id" AND t."locale" = 'es' LIMIT 1),
        p."slug"
    ), 120),
    NULLIF(p."coaDetails"->>'lotCode', ''),
    CASE WHEN jsonb_typeof(p."coaDetails"->'purityPercent') = 'number'
         THEN (p."coaDetails"->>'purityPercent')::DECIMAL(5,2) END,
    NULLIF(p."coaDetails"->>'laboratory', ''),
    NULLIF(p."coaDetails"->>'verificationKey', ''),
    p."coaObjectKey",
    'application/pdf',
    true,
    p."sortOrder",
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "product" p
WHERE p."showCoa" AND p."coaObjectKey" IS NOT NULL AND p."deletedAt" IS NULL;
