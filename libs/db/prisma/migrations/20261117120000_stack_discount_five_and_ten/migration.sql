-- The stack-discount schedule becomes 2 units -5 %, 3 units -10 % (client
-- request, 17 November 2026, launched with the Black Month 2x1). It was
-- -10 % / -15 %.
--
-- The schedule's tier prices are STORED per variant (`computeStackDiscountTiers`
-- in `libs/contracts` runs on write), so changing the constant re-prices
-- nothing that already exists. This re-prices every stack-discount tier with
-- the new percentages, using the same arithmetic as the contract:
-- round half up of `base * (100 - pct) / 100`, exact in numeric.
--
-- Only products with `stackDiscountEnabled`: a manual tier is an operator's
-- own price and is left alone. DATA ONLY: no schema change.
UPDATE "product_variant_price_tier" AS t
SET "unitPriceGross" = ROUND(v."priceGross" * (100 - CASE t."minQuantity" WHEN 2 THEN 5 ELSE 10 END) / 100.0)
FROM "product_variant" AS v
JOIN "product" AS p ON p."id" = v."productId"
WHERE t."variantId" = v."id"
  AND p."stackDiscountEnabled"
  AND t."minQuantity" IN (2, 3);
