import { Inject, Injectable } from "@nestjs/common";
import type { ServerEnv } from "@nexum/config";
import type { Promotion } from "@nexum/contracts";

import { SERVER_CONFIG } from "../config/config.module";

type PromotionEnv = Pick<ServerEnv, "PROMO_2X1_STARTS_AT" | "PROMO_2X1_ENDS_AT">;

/**
 * The promotion running at `now`, or null — from the 2x1 window in config.
 *
 * ONE ANSWER for every caller: the cart (which free units a line gets), the
 * order (which zero-priced lines it writes) and `GET /v1/promotions/current`
 * (what the storefront advertises and counts down to). `libs/config` has
 * already proven the window is a pair and in order.
 */
export function activePromotion(env: PromotionEnv, now: Date): Promotion | null {
  if (env.PROMO_2X1_STARTS_AT === undefined || env.PROMO_2X1_ENDS_AT === undefined) return null;
  const startsAt = new Date(env.PROMO_2X1_STARTS_AT);
  const endsAt = new Date(env.PROMO_2X1_ENDS_AT);
  if (now < startsAt || now >= endsAt) return null;
  return { kind: "BUY_ONE_GET_ONE", startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() };
}

@Injectable()
export class PromotionService {
  constructor(@Inject(SERVER_CONFIG) private readonly config: ServerEnv) {}

  current(now: Date = new Date()): Promotion | null {
    return activePromotion(this.config, now);
  }
}
