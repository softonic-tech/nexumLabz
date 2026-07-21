import { TAGADA_WEBHOOK_ROUTE } from "../modules/payments/webhook/tagada-webhook.controller";

/**
 * Routed paths that must be agreed on by BOTH Nest's router and raw Express.
 *
 * WHY THIS IS ITS OWN MODULE AND NOT PART OF `main.ts`. `main.ts` calls
 * `bootstrap()` at import time, which loads and validates the environment and
 * calls `process.exit(1)` when it cannot. Anything importing it — a test, a
 * script — starts the server as a side effect. Constants that other code needs
 * to reference therefore cannot live there.
 */

/**
 * The version prefix every routed endpoint sits behind.
 *
 * Retrofitting a prefix once clients exist means either breaking them or
 * maintaining two routing tables, so it is applied from the start.
 */
export const API_GLOBAL_PREFIX = "v1";

/**
 * The fully-prefixed Express path of the TagadaPay webhook.
 *
 * DERIVED, NEVER RETYPED. `setGlobalPrefix` rewrites Nest's router but has no
 * effect on raw Express middleware mounts, so this is the one place the two
 * routing worlds are reconciled by hand — and a hand-reconciled duplicate string
 * is exactly the thing that drifts. If it did drift, the raw-body middleware
 * would silently never run, the controller would still be reached with no raw
 * body attached, and every delivery would fail closed with RAW_BODY_UNAVAILABLE.
 * No type-checker can see that; `app.module.test.ts` asserts it instead.
 */
export const TAGADA_WEBHOOK_PATH = `/${API_GLOBAL_PREFIX}/${TAGADA_WEBHOOK_ROUTE}`;
