-- Per-partner commission rate in basis points (1500 = 15%). Existing partners
-- take the standard rate; staff edit it per agreement.
ALTER TABLE "affiliate" ADD COLUMN "commissionBps" INTEGER NOT NULL DEFAULT 1500;
ALTER TABLE "affiliate" ADD CONSTRAINT "affiliate_commissionBps_range" CHECK ("commissionBps" BETWEEN 0 AND 10000);
