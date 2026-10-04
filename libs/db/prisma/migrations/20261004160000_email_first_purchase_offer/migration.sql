CREATE TABLE "email_offer" (
    "id" UUID NOT NULL,
    "email" CITEXT NOT NULL,
    "discountId" UUID NOT NULL,
    "locale" "Locale" NOT NULL DEFAULT 'es',
    "lastEmailedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "email_offer_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "email_offer_email_key" ON "email_offer"("email");
CREATE UNIQUE INDEX "email_offer_discountId_key" ON "email_offer"("discountId");
ALTER TABLE "email_offer" ADD CONSTRAINT "email_offer_discountId_fkey" FOREIGN KEY ("discountId") REFERENCES "discount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "order" ADD COLUMN "affiliateId" UUID;
ALTER TABLE "order" ADD COLUMN "affiliateCode" VARCHAR(64);
CREATE INDEX "order_affiliateId_placedAt_idx" ON "order"("affiliateId", "placedAt");
ALTER TABLE "order" ADD CONSTRAINT "order_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "affiliate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
