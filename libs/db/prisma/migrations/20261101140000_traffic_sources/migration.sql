-- Sales and visits by traffic source (client request, November 2026; roadmap
-- NX-20: "tiktok, instagram, facebook, orgánico SEO… datos de ventas generadas
-- de cada fuente y los clicks en cada día").
--
-- ADDITIVE ONLY: one enum, six nullable order columns, one counter table. Every
-- existing order keeps nulls ("unattributed" in the report); nothing is
-- backfilled, because nothing recorded where those orders came from.

-- Mirrors TRAFFIC_SOURCES in libs/contracts (`classifyTrafficSource`).
CREATE TYPE "TrafficSource" AS ENUM (
  'TIKTOK',
  'INSTAGRAM',
  'FACEBOOK',
  'ORGANIC_SEARCH',
  'PAID_SEARCH',
  'TELEGRAM',
  'EMAIL',
  'REFERRAL',
  'DIRECT'
);

-- The order's source, classified by the API from the raw signals the
-- storefront sent at checkout, plus those raw tags. No identifiers: never a
-- click id, never a URL with its query string.
ALTER TABLE "order"
  ADD COLUMN "trafficSource" "TrafficSource",
  ADD COLUMN "utmSource"     VARCHAR(100),
  ADD COLUMN "utmMedium"     VARCHAR(100),
  ADD COLUMN "utmCampaign"   VARCHAR(150),
  ADD COLUMN "referrerHost"  VARCHAR(255),
  ADD COLUMN "landingPath"   VARCHAR(500);

CREATE INDEX "order_trafficSource_placedAt_idx" ON "order" ("trafficSource", "placedAt");

-- Landings per UTC day and source: anonymous counters, one row per pair.
CREATE TABLE "traffic_visit_daily" (
  "day"    DATE            NOT NULL,
  "source" "TrafficSource" NOT NULL,
  "visits" INTEGER         NOT NULL DEFAULT 0,

  CONSTRAINT "traffic_visit_daily_pkey" PRIMARY KEY ("day", "source"),
  CONSTRAINT "traffic_visit_daily_visits_check" CHECK ("visits" >= 0)
);

COMMENT ON TABLE "traffic_visit_daily" IS
  'Anonymous landings per UTC day and traffic source (admin sales-by-source report). No visitor identifiers of any kind.';
