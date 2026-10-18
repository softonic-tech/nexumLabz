import { createHash } from "node:crypto";
import type { CurrencyCode, StoredAdAttribution } from "@nexum/contracts";
import { toDecimalString, type Minor } from "@nexum/money";

/**
 * Server-side purchase reporting to the ad platforms — the Meta Conversions
 * API and the TikTok Events API.
 *
 * WHY SERVER-SIDE: the browser pixels miss a real share of purchases (ad
 * blockers, Safari's tracking prevention, a buyer who closes the tab before
 * the confirmation page). The API knows for certain when an order is PAID, so
 * it reports the purchase itself. Both platforms DEDUPLICATE against the
 * pixel's own event by `event_id`, and the storefront tags its Purchase with
 * the same order number, so a sale seen twice still counts once.
 *
 * CONSENT: only orders that carry `adAttribution` are reported — the
 * storefront records it only when the buyer accepted marketing cookies. The
 * email is SHA-256 hashed (normalised first, as both platforms require)
 * before it leaves this process; nothing else personal is sent.
 */

/** What a purchase report needs from the order. */
export interface PurchaseFacts {
  readonly orderNumber: string;
  readonly email: string;
  readonly value: Minor;
  readonly currency: CurrencyCode;
  readonly paidAt: Date;
  readonly items: readonly { readonly sku: string; readonly quantity: number }[];
  readonly attribution: StoredAdAttribution;
}

export interface MetaConfig {
  readonly pixelId: string;
  readonly accessToken: string;
}

export interface TikTokConfig {
  readonly pixelId: string;
  readonly accessToken: string;
}

/** A rejection worth retrying (network, 5xx, 429) vs. one that will never succeed. */
export class AdConversionError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "AdConversionError";
  }
}

export const META_GRAPH_VERSION = "v21.0";
const TIKTOK_EVENTS_URL = "https://business-api.tiktok.com/open_api/v1.3/event/track/";
const REQUEST_TIMEOUT_MS = 10_000;

export function sha256Email(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

function majorUnits(value: Minor, currency: CurrencyCode): number {
  return Number(toDecimalString(value, currency));
}

export function metaPurchaseBody(facts: PurchaseFacts): Record<string, unknown> {
  const { attribution } = facts;
  return {
    data: [
      {
        event_name: "Purchase",
        event_time: Math.floor(facts.paidAt.getTime() / 1000),
        event_id: facts.orderNumber,
        action_source: "website",
        ...(attribution.sourceUrl === null ? {} : { event_source_url: attribution.sourceUrl }),
        user_data: {
          em: [sha256Email(facts.email)],
          ...(attribution.fbp === null ? {} : { fbp: attribution.fbp }),
          ...(attribution.fbc === null ? {} : { fbc: attribution.fbc }),
          ...(attribution.userAgent === null ? {} : { client_user_agent: attribution.userAgent }),
        },
        custom_data: {
          currency: facts.currency,
          value: majorUnits(facts.value, facts.currency),
          order_id: facts.orderNumber,
          content_type: "product",
          content_ids: facts.items.map((item) => item.sku),
          num_items: facts.items.reduce((total, item) => total + item.quantity, 0),
        },
      },
    ],
  };
}

export function tiktokPurchaseBody(facts: PurchaseFacts, pixelId: string): Record<string, unknown> {
  const { attribution } = facts;
  return {
    event_source: "web",
    event_source_id: pixelId,
    data: [
      {
        event: "CompletePayment",
        event_time: Math.floor(facts.paidAt.getTime() / 1000),
        event_id: facts.orderNumber,
        user: {
          email: sha256Email(facts.email),
          ...(attribution.ttp === null ? {} : { ttp: attribution.ttp }),
          ...(attribution.ttclid === null ? {} : { ttclid: attribution.ttclid }),
          ...(attribution.userAgent === null ? {} : { user_agent: attribution.userAgent }),
        },
        properties: {
          currency: facts.currency,
          value: majorUnits(facts.value, facts.currency),
          order_id: facts.orderNumber,
          content_type: "product",
          contents: facts.items.map((item) => ({ content_id: item.sku, quantity: item.quantity })),
        },
        ...(attribution.sourceUrl === null ? {} : { page: { url: attribution.sourceUrl } }),
      },
    ],
  };
}

async function post(
  fetchImpl: typeof fetch,
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    // Network failure or our own timeout. The message is ours: a thrown fetch
    // error can carry the request, and with it the access token.
    throw new AdConversionError(`Request to ${new URL(url).host} failed`, true);
  } finally {
    clearTimeout(timer);
  }
}

function classify(platform: string, status: number): AdConversionError {
  return new AdConversionError(
    `${platform} rejected the purchase report with status ${String(status)}`,
    status === 429 || status >= 500,
  );
}

export async function sendMetaPurchase(
  config: MetaConfig,
  facts: PurchaseFacts,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<void> {
  const url = new URL(`https://graph.facebook.com/${META_GRAPH_VERSION}/${config.pixelId}/events`);
  url.searchParams.set("access_token", config.accessToken);
  const response = await post(fetchImpl, url.toString(), {}, metaPurchaseBody(facts));
  await response.body?.cancel();
  if (!response.ok) throw classify("Meta", response.status);
}

export async function sendTikTokPurchase(
  config: TikTokConfig,
  facts: PurchaseFacts,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<void> {
  const response = await post(
    fetchImpl,
    TIKTOK_EVENTS_URL,
    { "Access-Token": config.accessToken },
    tiktokPurchaseBody(facts, config.pixelId),
  );
  if (!response.ok) {
    await response.body?.cancel();
    throw classify("TikTok", response.status);
  }
  // TikTok answers 200 with `{ code: 0 }` on success and a non-zero code on a
  // rejected payload — a 200 alone proves nothing.
  const json: unknown = await response.json().catch(() => null);
  const code = typeof json === "object" && json !== null && "code" in json ? json.code : undefined;
  if (code !== 0) {
    throw new AdConversionError(`TikTok rejected the purchase report (code ${String(code)})`, false);
  }
}
