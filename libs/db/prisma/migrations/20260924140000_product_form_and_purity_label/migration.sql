-- PRODUCT SPEC TABLE — §9 of
-- docs/superpowers/specs/2026-09-24-client-feedback-changes.md.
--
-- `form` feeds the FORMA cell of the storefront spec table. NOT NULL with a
-- default, so every existing row gets LYOPHILIZED with no backfill.
--
-- `purityLabel` is a product-level FALLBACK for the PUREZA cell, read only
-- when the displayed variant has no batch on record. Nullable: absent means
-- "no claim", and the storefront hides the value rather than inventing one.

CREATE TYPE "ProductForm" AS ENUM ('LYOPHILIZED', 'SOLUTION', 'CAPSULE', 'OTHER');

ALTER TABLE "product" ADD COLUMN "form" "ProductForm" NOT NULL DEFAULT 'LYOPHILIZED';

ALTER TABLE "product" ADD COLUMN "purityLabel" VARCHAR(40);
