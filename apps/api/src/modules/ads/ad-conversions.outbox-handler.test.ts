import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";

import { AdConversionsOutboxHandler } from "./ad-conversions.outbox-handler";
import { sha256Email } from "./ad-conversions";

const ORDER_ID = "11111111-1111-4111-8111-111111111111";
const ATTRIBUTION = {
  fbp: "fb.1.1700000000.123",
  fbc: "fb.1.1700000000.AbCdEf",
  ttp: "ttp-abc",
  ttclid: "ttclid-xyz",
  sourceUrl: "https://nexumlabs.eu/checkout",
  userAgent: "Mozilla/5.0",
};

function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    orderNumber: "NX-2026-000123",
    email: " Buyer@Example.com ",
    currency: "EUR",
    grandTotal: 14797,
    paidAt: new Date("2026-10-18T10:00:00.000Z"),
    placedAt: new Date("2026-10-18T09:58:00.000Z"),
    adAttribution: ATTRIBUTION,
    items: [{ sku: "BPC-10", quantity: 2 }],
    ...overrides,
  };
}

const BOTH = {
  META_PIXEL_ID: "1141781928804319",
  META_CAPI_ACCESS_TOKEN: "meta-secret",
  TIKTOK_PIXEL_ID: "DB8ASIRC77UC7FTGKS60",
  TIKTOK_EVENTS_ACCESS_TOKEN: "tiktok-secret",
};

function build(options: { config?: Partial<typeof BOTH>; row?: unknown; tiktokCode?: number; metaStatus?: number } = {}) {
  const requests: { url: string; init: RequestInit }[] = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, init: init ?? {} });
    if (url.includes("tiktok")) return new Response(JSON.stringify({ code: options.tiktokCode ?? 0 }), { status: 200 });
    return new Response("{}", { status: options.metaStatus ?? 200 });
  });
  const findUnique = vi.fn(async () => (options.row === undefined ? orderRow() : options.row));
  const handler = new AdConversionsOutboxHandler(
    { order: { findUnique } } as never,
    options.config ?? BOTH,
    fetchImpl as unknown as typeof fetch,
  );
  return { handler, requests, findUnique };
}

function body(request: { init: RequestInit } | undefined): Record<string, unknown> {
  return JSON.parse(String(request?.init.body)) as Record<string, unknown>;
}

describe("AdConversionsOutboxHandler", () => {
  it("reports a consented purchase to Meta and TikTok with the order number as the dedup id", async () => {
    const { handler, requests } = build();

    await handler.handle({ orderId: ORDER_ID });

    const meta = requests.find((request) => request.url.includes("graph.facebook.com"));
    const tiktok = requests.find((request) => request.url.includes("tiktok"));
    expect(meta?.url).toContain("/1141781928804319/events");
    expect(meta?.url).toContain("access_token=meta-secret");
    expect(body(meta)).toMatchObject({
      data: [
        {
          event_name: "Purchase",
          event_id: "NX-2026-000123",
          event_time: 1792317600,
          action_source: "website",
          user_data: { em: [sha256Email("buyer@example.com")], fbp: ATTRIBUTION.fbp, fbc: ATTRIBUTION.fbc },
          custom_data: { value: 147.97, currency: "EUR", content_ids: ["BPC-10"], num_items: 2 },
        },
      ],
    });
    expect((tiktok?.init.headers as Record<string, string>)["Access-Token"]).toBe("tiktok-secret");
    expect(body(tiktok)).toMatchObject({
      event_source_id: "DB8ASIRC77UC7FTGKS60",
      data: [{ event: "CompletePayment", event_id: "NX-2026-000123", properties: { value: 147.97 } }],
    });
  });

  it("never sends the raw email anywhere", async () => {
    const { handler, requests } = build();

    await handler.handle({ orderId: ORDER_ID });

    for (const request of requests) expect(String(request.init.body).toLowerCase()).not.toContain("buyer@example.com");
  });

  it("reports nothing for an order without marketing consent", async () => {
    const { handler, requests } = build({ row: orderRow({ adAttribution: null }) });

    await handler.handle({ orderId: ORDER_ID });

    expect(requests).toEqual([]);
  });

  it("is a no-op, without even reading the order, when no platform is configured", async () => {
    const { handler, requests, findUnique } = build({ config: {} });

    await handler.handle({ orderId: ORDER_ID });

    expect(findUnique).not.toHaveBeenCalled();
    expect(requests).toEqual([]);
  });

  it("reports to the one configured platform only", async () => {
    const { handler, requests } = build({ config: { META_PIXEL_ID: BOTH.META_PIXEL_ID, META_CAPI_ACCESS_TOKEN: "t" } });

    await handler.handle({ orderId: ORDER_ID });

    expect(requests.map((request) => new URL(request.url).host)).toEqual(["graph.facebook.com"]);
  });

  it("throws for the outbox to retry when a platform fails, after still trying the other", async () => {
    const { handler, requests } = build({ metaStatus: 503 });

    await expect(handler.handle({ orderId: ORDER_ID })).rejects.toThrow(/503/);
    expect(requests).toHaveLength(2);
  });

  it("treats TikTok's 200-with-error-code as a failure", async () => {
    const { handler } = build({ tiktokCode: 40002 });

    await expect(handler.handle({ orderId: ORDER_ID })).rejects.toThrow(/40002/);
  });
});
