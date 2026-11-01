import {
  recordVisitResponseSchema,
  recordVisitSchema,
  type RecordVisitResponse,
  type TrafficSignals,
} from "@nexum/contracts";

import { apiRequest } from "./http";

/**
 * Report one landing to the sales-by-source counter (`POST /v1/visits`, NX-20).
 *
 * FROM THE BROWSER, DIRECTLY — never through a storefront route handler — for
 * the reason `contact.ts` spells out: the API's throttle keys on the socket
 * address, and a proxy would put every visitor in the world in one bucket.
 *
 * Fire-and-forget at the call site: a lost visit is a counter one short, never
 * something to show a shopper.
 */
export async function recordVisit(signals: TrafficSignals): Promise<RecordVisitResponse> {
  const { data } = await apiRequest({
    method: "POST",
    path: "/visits",
    schema: recordVisitResponseSchema,
    body: recordVisitSchema.parse(signals),
    cache: "no-store",
  });
  return data;
}
