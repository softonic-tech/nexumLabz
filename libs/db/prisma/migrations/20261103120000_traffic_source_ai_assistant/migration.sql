-- AI assistants as a traffic source (client request, November 2026): visits
-- and orders from a link ChatGPT, Perplexity, Claude, Gemini or Copilot cited.
--
-- ADDITIVE ONLY: one enum value, nothing backfilled. Mirrors TRAFFIC_SOURCES in
-- libs/contracts, which places it after PAID_SEARCH — so does the enum, to keep
-- the two in the same order.
--
-- MUST RUN BEFORE THE API DEPLOYS: an API that classifies a landing as
-- AI_ASSISTANT against a database without this value fails the visit insert.
ALTER TYPE "TrafficSource" ADD VALUE 'AI_ASSISTANT' AFTER 'PAID_SEARCH';
