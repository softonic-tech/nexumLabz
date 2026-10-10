import { z } from "zod";
import type { ServerApiClient } from "@/lib/api/client";
import type { ApiResult } from "@/lib/api/errors";

/**
 * Mirrors the API's `PartnerStats`: only the signed-in partner's own codes,
 * attributed totals, and order references. The commission fields are
 * `.default()`ed so this page still parses an API that predates them.
 */
const affiliateSaleSchema = z.object({
  orderNumber: z.string(),
  discountCode: z.string(),
  revenueMinor: z.number().int().min(0),
  commissionMinor: z.number().int().min(0).default(0),
  placedAt: z.string().datetime(),
}).strict();

export const partnerStatsSchema = z
  .object({
    discountCodes: z.array(z.string()),
    redemptionCount: z.number().int().min(0),
    revenueMinor: z.number().int().min(0),
    commissionBps: z.number().int().min(0).max(10_000).default(1500),
    commissionMinor: z.number().int().min(0).default(0),
    sales: z.array(affiliateSaleSchema),
  })
  .strict();

export type PartnerStats = z.infer<typeof partnerStatsSchema>;

/**
 * The one read the partner area needs. `GET /partner/me` derives the
 * affiliate row from the caller's OWN session — there is no id to pass and
 * none this function accepts, which is the whole IDOR defence on this side
 * too: there is nothing here a partner could tamper with to read someone
 * else's numbers.
 */
export async function getPartnerStats(client: ServerApiClient): Promise<ApiResult<PartnerStats>> {
  return client.get("/partner/me", partnerStatsSchema);
}
