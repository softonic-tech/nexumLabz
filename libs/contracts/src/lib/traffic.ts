import { z } from "zod";
import { currencyCodeSchema } from "./money";

/**
 * TRAFFIC SOURCES — where a visit, and the order it led to, came from
 * (roadmap NX-20: "tiktok, instagram, facebook, orgánico SEO… datos de ventas
 * generadas de cada fuente y los clicks en cada día").
 *
 * ONE CLASSIFIER, ON THE BOUNDARY BOTH SIDES IMPORT. The storefront collects the
 * raw signals (UTM tags, the referring host, which ad click id was present) and
 * sends them; the API classifies them with `classifyTrafficSource` and stores
 * the result. A visit and an order are therefore always bucketed by the same
 * rule, and the browser never gets to name its own source.
 *
 * A CLOSED SET, in display order. A new platform is a contract change and a
 * migration (the Postgres enum `TrafficSource` mirrors it), which is the point:
 * the admin report has one card per member and must never meet a value it has
 * no card for.
 *
 * `AI_ASSISTANT` (ChatGPT, Perplexity, Claude, Gemini, Copilot…) was the
 * first such change: a visitor following a link an assistant cited.
 */
export const TRAFFIC_SOURCES = [
  "TIKTOK",
  "INSTAGRAM",
  "FACEBOOK",
  "ORGANIC_SEARCH",
  "PAID_SEARCH",
  "AI_ASSISTANT",
  "TELEGRAM",
  "EMAIL",
  "REFERRAL",
  "DIRECT",
] as const;

export const trafficSourceSchema = z.enum(TRAFFIC_SOURCES);
export type TrafficSource = z.infer<typeof trafficSourceSchema>;

/**
 * Which ad-platform click id the landing URL carried — the KIND only. The id
 * itself is a personal identifier and has no business in an analytics row;
 * whether it was there is all the classifier needs.
 */
export const clickIdKindSchema = z.enum(["gclid", "fbclid", "ttclid"]);
export type ClickIdKind = z.infer<typeof clickIdKindSchema>;

/** A bare host name, lower-cased: `l.instagram.com`, never a URL or a path. */
const hostSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(255)
  .regex(/^[a-z0-9.-]+$/, "a bare host name");

/** A path only (`/products/bpc-157`) — no query string, which could carry personal data. */
const pathSchema = z
  .string()
  .max(500)
  .regex(/^\/[^?#\s]*$/, "a path without query or fragment");

const tagSchema = (max: number) => z.string().trim().toLowerCase().min(1).max(max);

/**
 * The raw signals of one landing, as the storefront reads them from the
 * landing URL and `document.referrer`.
 *
 * Every field is nullable AND defaulted, so a caller sends only what it has.
 * `referrerHost` is null for an internal or absent referrer — the storefront
 * drops its own host before sending, so "came from our own page" never reads
 * as a referral.
 */
export const trafficSignalsSchema = z
  .object({
    utmSource: tagSchema(100).nullable().default(null),
    utmMedium: tagSchema(100).nullable().default(null),
    utmCampaign: tagSchema(150).nullable().default(null),
    referrerHost: hostSchema.nullable().default(null),
    landingPath: pathSchema.nullable().default(null),
    clickId: clickIdKindSchema.nullable().default(null),
  })
  .strict();

export type TrafficSignals = z.infer<typeof trafficSignalsSchema>;

/** `POST /v1/visits` — one anonymous landing, counted per day and source. */
export const recordVisitSchema = trafficSignalsSchema;
export type RecordVisit = z.infer<typeof recordVisitSchema>;

export const recordVisitResponseSchema = z
  .object({ source: trafficSourceSchema })
  .strict();

export type RecordVisitResponse = z.infer<typeof recordVisitResponseSchema>;

// ---------------------------------------------------------------------------
// The classifier
// ---------------------------------------------------------------------------

/** `host` is `domain` or a subdomain of it. */
function onDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

const TIKTOK_DOMAINS = ["tiktok.com", "tiktokv.com"];
const INSTAGRAM_DOMAINS = ["instagram.com"];
const FACEBOOK_DOMAINS = ["facebook.com", "fb.com", "fb.me", "messenger.com"];
const TELEGRAM_DOMAINS = ["t.me", "telegram.org", "telegram.me"];
/**
 * AI assistants' chat front ends — the hosts, not the companies: `chat.openai.com`
 * is ChatGPT, `platform.openai.com` linking to the shop is a referral. Google's
 * and Microsoft's assistants live on the search giants' own domains, which is
 * why this list is checked BEFORE search (`gemini.google.com` is not a search).
 */
const AI_ASSISTANT_DOMAINS = [
  "chatgpt.com",
  "chat.openai.com",
  "perplexity.ai",
  "claude.ai",
  "gemini.google.com",
  "bard.google.com",
  "copilot.microsoft.com",
  "chat.deepseek.com",
  "chat.mistral.ai",
];
const WEBMAIL_HOSTS = [
  "outlook.live.com",
  "outlook.office.com",
  "outlook.office365.com",
];
/** Search engines by registrable name. */
const SEARCH_DOMAINS = [
  "bing.com",
  "duckduckgo.com",
  "ecosia.org",
  "qwant.com",
  "startpage.com",
  "search.brave.com",
  "baidu.com",
];
/**
 * The search FRONT PAGES of the engines with a domain per country — `google.es`,
 * `www.google.co.uk`, `search.yahoo.com` — and nothing else on those domains:
 * `docs.google.com` or `accounts.google.com` linking to the shop is a referral,
 * not a search.
 */
const SEARCH_PATTERNS = [
  /^(www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/,
  /^([a-z]{2}\.)?search\.yahoo\.[a-z.]+$/,
  /^(www\.)?yandex\.[a-z.]+$/,
];

/**
 * Android apps, which send `android-app://<package>/` as the referrer — the
 * host the storefront reads is the package name. Gmail's app is an email click,
 * not a Google search.
 */
const ANDROID_APPS: Readonly<Record<string, TrafficSource>> = {
  "com.google.android.gm": "EMAIL",
  "com.google.android.googlequicksearchbox": "ORGANIC_SEARCH",
  "com.instagram.android": "INSTAGRAM",
  "com.zhiliaoapp.musically": "TIKTOK",
  "com.ss.android.ugc.trill": "TIKTOK",
  "com.facebook.katana": "FACEBOOK",
  "com.facebook.lite": "FACEBOOK",
  "com.facebook.orca": "FACEBOOK",
  "org.telegram.messenger": "TELEGRAM",
  "org.telegram.messenger.web": "TELEGRAM",
  "com.openai.chatgpt": "AI_ASSISTANT",
  "ai.perplexity.app.android": "AI_ASSISTANT",
  "com.anthropic.claude": "AI_ASSISTANT",
  "com.google.android.apps.bard": "AI_ASSISTANT",
  "com.microsoft.copilot": "AI_ASSISTANT",
};

const PAID_MEDIUMS = new Set(["cpc", "ppc", "paid", "paidsearch", "paid_search", "paid-search", "sem"]);
const EMAIL_TAGS = new Set(["email", "e-mail", "newsletter", "mail"]);

function socialFromTag(tag: string): TrafficSource | null {
  if (tag.includes("tiktok")) return "TIKTOK";
  if (tag.includes("instagram") || tag === "ig") return "INSTAGRAM";
  if (tag.includes("facebook") || tag === "fb" || tag === "meta") return "FACEBOOK";
  if (tag.includes("telegram") || tag === "tg") return "TELEGRAM";
  return null;
}

/**
 * ChatGPT tags the links it cites `utm_source=chatgpt.com` on its own; the
 * others are matched by name the same way. Checked BEFORE the search tags:
 * `gemini.google.com` contains "google".
 */
const AI_ASSISTANT_TAGS = ["chatgpt", "openai", "perplexity", "claude", "gemini", "copilot", "deepseek", "mistral"];

const SEARCH_TAGS = ["google", "bing", "duckduckgo", "yahoo", "ecosia", "qwant", "yandex", "baidu", "brave"];

function platformFromHost(host: string): TrafficSource | null {
  const app = ANDROID_APPS[host];
  if (app !== undefined) return app;
  if (TIKTOK_DOMAINS.some((domain) => onDomain(host, domain))) return "TIKTOK";
  if (INSTAGRAM_DOMAINS.some((domain) => onDomain(host, domain))) return "INSTAGRAM";
  if (FACEBOOK_DOMAINS.some((domain) => onDomain(host, domain))) return "FACEBOOK";
  if (TELEGRAM_DOMAINS.some((domain) => onDomain(host, domain))) return "TELEGRAM";
  if (AI_ASSISTANT_DOMAINS.some((domain) => onDomain(host, domain))) return "AI_ASSISTANT";
  // Webmail BEFORE search: `mail.google.com` is a Google host but an email click.
  if (host.startsWith("mail.") || host.startsWith("webmail.") || WEBMAIL_HOSTS.includes(host)) {
    return "EMAIL";
  }
  return null;
}

function isSearchHost(host: string): boolean {
  return (
    SEARCH_DOMAINS.some((domain) => onDomain(host, domain)) ||
    SEARCH_PATTERNS.some((pattern) => pattern.test(host))
  );
}

/**
 * Bucket one landing.
 *
 * In order of how much each signal can be trusted to say what the merchant
 * meant:
 *
 *  1. UTM TAGS WIN. They are the merchant's own label on the link
 *     (`?utm_source=instagram`), the only signal that survives the in-app
 *     browsers that strip the referrer — which is why the client's UTM guide
 *     matters more than anything here.
 *     An AI assistant's tag (`utm_source=chatgpt.com`) is read before the
 *     search tags, so `gemini.google.com` is never "google" search.
 *  2. THE REFERRING HOST, for the platforms by name (TikTok, Instagram,
 *     Facebook, Telegram, AI assistants, webmail), then search engines:
 *     organic, or paid when a Google Ads click id came with it. An assistant
 *     host wins even with a `gclid` — it is not a search results page.
 *  3. A CLICK ID with no usable referrer: `ttclid` is TikTok, `fbclid` is Meta
 *     (Facebook — Instagram's own links say so through rule 2 or a UTM tag),
 *     `gclid` is paid search.
 *  4. Any other referrer is a REFERRAL; nothing at all is DIRECT.
 */
export function classifyTrafficSource(
  signals: Pick<TrafficSignals, "utmSource" | "utmMedium" | "referrerHost" | "clickId">,
): TrafficSource {
  const source = signals.utmSource;
  const medium = signals.utmMedium;

  if (source !== null) {
    const social = socialFromTag(source);
    if (social !== null) return social;
    if (AI_ASSISTANT_TAGS.some((tag) => source.includes(tag))) return "AI_ASSISTANT";
    if (SEARCH_TAGS.some((tag) => source.includes(tag))) {
      return medium !== null && PAID_MEDIUMS.has(medium) ? "PAID_SEARCH" : "ORGANIC_SEARCH";
    }
    if (EMAIL_TAGS.has(source) || (medium !== null && EMAIL_TAGS.has(medium))) return "EMAIL";
    return "REFERRAL";
  }

  if (medium !== null && EMAIL_TAGS.has(medium)) return "EMAIL";

  const host = signals.referrerHost;
  if (host !== null) {
    const platform = platformFromHost(host);
    if (platform !== null) return platform;
    if (isSearchHost(host)) return signals.clickId === "gclid" ? "PAID_SEARCH" : "ORGANIC_SEARCH";
  }

  if (signals.clickId === "ttclid") return "TIKTOK";
  if (signals.clickId === "fbclid") return "FACEBOOK";
  if (signals.clickId === "gclid") return "PAID_SEARCH";

  return host === null ? "DIRECT" : "REFERRAL";
}

/** What an order stores: the classified source plus the raw tags, for drilling down later. */
export interface TrafficAttribution {
  readonly trafficSource: TrafficSource;
  readonly utmSource: string | null;
  readonly utmMedium: string | null;
  readonly utmCampaign: string | null;
  readonly referrerHost: string | null;
  readonly landingPath: string | null;
}

export function toTrafficAttribution(signals: TrafficSignals): TrafficAttribution {
  return {
    trafficSource: classifyTrafficSource(signals),
    utmSource: signals.utmSource,
    utmMedium: signals.utmMedium,
    utmCampaign: signals.utmCampaign,
    referrerHost: signals.referrerHost,
    landingPath: signals.landingPath,
  };
}

// ---------------------------------------------------------------------------
// The admin report — `GET /v1/admin/metrics/traffic-sources`
// ---------------------------------------------------------------------------

const countSchema = z.number().int().nonnegative();
/**
 * An AGGREGATE of integer minor units — deliberately not `Minor`, whose
 * single-transaction cap a period's revenue may legitimately exceed (the same
 * reasoning as the admin metrics' `MinorTotal`). Net of refunds, so it can
 * only go negative if refunds outran sales in the window.
 */
const aggregateMinorSchema = z.number().int();

export const trafficSourceStatsSchema = z
  .object({
    source: trafficSourceSchema,
    /** Landings counted by `POST /v1/visits`, summed over the window's days. */
    visits: countSchema,
    /** Orders PLACED (any status): checkouts started from this source. */
    checkouts: countSchema,
    /** Orders that became revenue (paid, fulfilled, shipped, delivered or refunded). */
    orders: countSchema,
    /** Net revenue of those orders: gross minus refunded. */
    revenue: aggregateMinorSchema,
  })
  .strict();

export type TrafficSourceStats = z.infer<typeof trafficSourceStatsSchema>;

export const trafficSourceDailySchema = z
  .object({
    /** `YYYY-MM-DD`, a UTC day — the same day boundary as the admin revenue series. */
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /**
     * Null for orders with no recorded source, so the "all sources" day rows
     * add up to the report's totals (which include them) — never visits,
     * which always have a source.
     */
    source: trafficSourceSchema.nullable(),
    visits: countSchema,
    orders: countSchema,
    revenue: aggregateMinorSchema,
  })
  .strict();

export type TrafficSourceDaily = z.infer<typeof trafficSourceDailySchema>;

export const trafficSourceReportSchema = z
  .object({
    from: z.string(),
    to: z.string(),
    currency: currencyCodeSchema,
    /** EVERY source, in `TRAFFIC_SOURCES` order, zeros included — one card each. */
    sources: z.array(trafficSourceStatsSchema),
    /** Sparse: only (day, source) pairs with a visit or an order, ascending by day; null source last. */
    daily: z.array(trafficSourceDailySchema),
    /**
     * Orders in the window with no recorded source — everything placed before
     * source capture shipped, plus checkouts from a browser that kept nothing.
     */
    unattributed: z
      .object({ checkouts: countSchema, orders: countSchema, revenue: aggregateMinorSchema })
      .strict(),
  })
  .strict();

export type TrafficSourceReport = z.infer<typeof trafficSourceReportSchema>;
