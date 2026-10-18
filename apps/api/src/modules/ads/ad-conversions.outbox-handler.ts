import { Inject, Injectable } from "@nestjs/common";
import { z } from "zod";
import type { ServerEnv } from "@nexum/config";
import { currencyCodeSchema, storedAdAttributionSchema } from "@nexum/contracts";
import { toMinor } from "@nexum/money";

import { SERVER_CONFIG } from "../config/config.module";
import { PrismaService } from "../prisma/prisma.service";
import type { OutboxHandler } from "../outbox/outbox.types";
import {
  sendMetaPurchase,
  sendTikTokPurchase,
  type MetaConfig,
  type PurchaseFacts,
  type TikTokConfig,
} from "./ad-conversions";

export const AD_CONVERSIONS_TOPIC = "ads.conversion";

/** Injected so tests exercise the real request building without the network. */
export const ADS_FETCH = Symbol("ADS_FETCH");

const payloadSchema = z.object({ orderId: z.string().uuid() });

type AdsConfig = Pick<
  ServerEnv,
  "META_PIXEL_ID" | "META_CAPI_ACCESS_TOKEN" | "TIKTOK_PIXEL_ID" | "TIKTOK_EVENTS_ACCESS_TOKEN"
>;

function pair(id: string | undefined, token: string | undefined): { pixelId: string; accessToken: string } | null {
  const pixelId = id?.trim() ?? "";
  const accessToken = token?.trim() ?? "";
  return pixelId === "" || accessToken === "" ? null : { pixelId, accessToken };
}

/**
 * `ads.conversion` — report one PAID order's purchase to the ad platforms.
 *
 * Produced by `settleOrderPaid` for every paid order; the decision to report
 * lives HERE so settlement stays ignorant of marketing. An order without
 * recorded consent (`adAttribution` null), or a deployment with no platform
 * configured, completes as a no-op. A platform failure throws, so the outbox
 * retries with backoff and dead-letters visibly at /admin/jobs; a retry may
 * re-send to a platform that already accepted it, which the shared `event_id`
 * (the order number) deduplicates.
 */
@Injectable()
export class AdConversionsOutboxHandler implements OutboxHandler {
  readonly topic = AD_CONVERSIONS_TOPIC;
  private readonly meta: MetaConfig | null;
  private readonly tiktok: TikTokConfig | null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(SERVER_CONFIG) config: AdsConfig,
    @Inject(ADS_FETCH) private readonly fetchImpl: typeof fetch,
  ) {
    this.meta = pair(config.META_PIXEL_ID, config.META_CAPI_ACCESS_TOKEN);
    this.tiktok = pair(config.TIKTOK_PIXEL_ID, config.TIKTOK_EVENTS_ACCESS_TOKEN);
  }

  async handle(payload: unknown): Promise<void> {
    if (this.meta === null && this.tiktok === null) return;

    const { orderId } = payloadSchema.parse(payload);
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        orderNumber: true,
        email: true,
        currency: true,
        grandTotal: true,
        paidAt: true,
        placedAt: true,
        adAttribution: true,
        items: { select: { sku: true, quantity: true } },
      },
    });
    if (order === null) return;

    // Parsed, not trusted: a JSON column. Unreadable reads as "no consent".
    const attribution = storedAdAttributionSchema.safeParse(order.adAttribution);
    if (!attribution.success) return;

    const facts: PurchaseFacts = {
      orderNumber: order.orderNumber,
      email: order.email,
      value: toMinor(order.grandTotal),
      currency: currencyCodeSchema.parse(order.currency),
      paidAt: order.paidAt ?? order.placedAt,
      items: order.items,
      attribution: attribution.data,
    };

    // Both attempted even if one fails, then the first failure is rethrown
    // for the retry — one platform's outage must not starve the other.
    const results = await Promise.allSettled([
      this.meta === null ? Promise.resolve() : sendMetaPurchase(this.meta, facts, this.fetchImpl),
      this.tiktok === null ? Promise.resolve() : sendTikTokPurchase(this.tiktok, facts, this.fetchImpl),
    ]);
    const failure = results.find((result) => result.status === "rejected");
    if (failure !== undefined) throw failure.reason;
  }
}
