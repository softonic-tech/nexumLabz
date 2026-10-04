-- Keep the existing applied code and add an audit list for submitted codes.
-- The existing discountCode column remains the one coupon used for pricing.
ALTER TABLE "cart"
  ADD COLUMN "discountCodes" VARCHAR(64)[] NOT NULL DEFAULT ARRAY[]::VARCHAR(64)[];

UPDATE "cart"
SET "discountCodes" = ARRAY["discountCode"]::VARCHAR(64)[]
WHERE "discountCode" IS NOT NULL;

ALTER TABLE "order"
  ADD COLUMN "discountCodes" VARCHAR(64)[] NOT NULL DEFAULT ARRAY[]::VARCHAR(64)[];

-- Backfill previously selected coupons from the redemption ledger where present.
UPDATE "order" o
SET "discountCodes" = ARRAY[d."code"]::VARCHAR(64)[]
FROM "discount_redemption" dr
JOIN "discount" d ON d.id = dr."discountId"
WHERE dr."orderId" = o.id;
