import { createHash } from "node:crypto";

import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
} from "@nestjs/common";
import { ApiExcludeEndpoint, ApiTags } from "@nestjs/swagger";
import type { ServerEnv } from "@nexum/config";
import type { Logger } from "@nexum/observability";

import { Public } from "../../../common/decorators/public.decorator";
import { SERVER_CONFIG } from "../../config/config.module";
import { LOGGER } from "../../observability/logger.module";
import { verifyTagadaSignature } from "./tagada-signature";
import {
  KNOWN_ENVELOPE_KEYS,
  SETTLEMENT_CRITICAL_KEYS,
  envelopeLayerConflicts,
  flattenTagadaEnvelope,
  isHandledEventType,
  tagadaWebhookEnvelopeSchema,
} from "./tagada-webhook.schemas";
import { TagadaWebhookService, type WebhookOutcome } from "./tagada-webhook.service";

/**
 * The RAW request body, as attached by `NestFactory.create(AppModule, { rawBody: true })`.
 *
 * Declared structurally rather than importing Express's `Request` type: this is the only
 * property the handler touches, and depending on the whole framework request type here
 * would couple the payments module to the HTTP adapter.
 */
export interface RawBodyRequest {
  readonly rawBody?: Buffer;
}

export interface WebhookAck {
  readonly received: true;
  readonly outcome: WebhookOutcome["status"];
}

/**
 * REPLAY DEFENCE — READ THIS BEFORE WEAKENING ANY OF IT.
 *
 * The approved spec mandates an `X-TagadaPay-Timestamp` header with a 5-minute window.
 * That header does not exist on the CRM plane: the HMAC covers the raw body ALONE
 * (`dist/utils/webhookVerification.js:10`), and the SDK ships no timestamp handling for
 * this plane at all. A captured CRM delivery is therefore replayable indefinitely as far
 * as the transport is concerned.
 *
 * Two things stand between that and a double-applied payment:
 *
 *   1. This window, enforced on a timestamp INSIDE the signed body. Because the value is
 *      covered by the HMAC an attacker cannot advance it without invalidating the
 *      signature, which makes it exactly as strong as Stripe's `t=` parameter. It is
 *      CONDITIONAL: the SDK ships no CRM event type, so we cannot require a field we have
 *      not proven exists.
 *   2. The ProviderEvent table, which is the ONLY unconditional defence — and whose
 *      criticality is therefore higher here than the approved spec assumed.
 *
 * If spike gate S1 shows no timestamp field in real deliveries, this check is dead weight
 * and ProviderEvent is load-bearing alone. Say so here; do not delete the comment.
 *
 * SPEC DEVIATION, RECORDED — approved spec §"Webhook handling" step 4 mandates an
 * `X-TagadaPay-Timestamp` HEADER. No such header exists on this plane, and honouring an
 * unsigned one would be strictly worse than nothing: it is not covered by the HMAC, so a
 * replayer would simply set it to `now` and walk straight through the window it was
 * supposed to close. The window is therefore enforced on a timestamp INSIDE the signed
 * body, or not at all. That deviation is written up in integration contract §4.3 and in
 * the supersession note on the approved spec itself; `whichEventsCarryNoTimestamp` below
 * is what makes "or not at all" MEASURABLE rather than merely admitted.
 */
const REPLAY_WINDOW_SECONDS = 300;

/**
 * Set once a handled, state-changing event has arrived carrying no timestamp at all.
 *
 * The gap this reports is the answer to spike gate S1, and it can only be answered from
 * production traffic. One line per process rather than one per delivery: if TagadaPay
 * ships no timestamp, EVERY delivery hits this, and a per-delivery warning would bury the
 * signal it exists to raise.
 */
let warnedMissingTimestamp = false;

/**
 * Top-level keys we have already warned about, so an additive vendor field produces one
 * log line per process rather than one per delivery.
 *
 * This is what buys back the visibility `.strict()` would have given on the envelope —
 * see the recorded deviation in `tagada-webhook.schemas.ts`.
 */
const warnedUnknownKeys = new Set<string>();

/**
 * Keys that are envelope PLUMBING, not vendor drift.
 *
 * `flattenTagadaEnvelope` merges the wrapper and its nested layers into one view, so the
 * wrapper's own keys survive into the flattened record. Warning about them would be a
 * false positive on every single delivery, which trains everyone to ignore the warning
 * that exists to catch a real additive field.
 */
const ENVELOPE_WRAPPER_KEYS: readonly string[] = ["data", "object", "payload"];

/**
 * The route this controller answers on, WITHOUT the global API prefix.
 *
 * Exported because `main.ts` must mount the raw-body middleware on exactly this
 * path and nothing else. Two independently-written string literals that have to
 * agree is the kind of coupling that fails silently — the middleware simply
 * never runs, the controller still gets the request, and every delivery 400s
 * with RAW_BODY_UNAVAILABLE. One constant, referenced twice.
 */
export const TAGADA_WEBHOOK_ROUTE = "webhooks/tagada";

/**
 * SHA-256 hex of the raw body — the dedupe identity of a body we could not parse.
 *
 * Computed ONLY after the HMAC has verified, so the value is derived from bytes that are
 * provably TagadaPay's. It is not a secret and is safe to log: it is a digest of a
 * payload we already refused to act on.
 */
function digestOf(rawBody: Buffer): string {
  return createHash("sha256").update(rawBody).digest("hex");
}

@ApiTags("payments")
@Controller(TAGADA_WEBHOOK_ROUTE)
export class TagadaWebhookController {
  constructor(
    private readonly webhooks: TagadaWebhookService,
    @Inject(SERVER_CONFIG) private readonly config: ServerEnv,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /**
   * The TagadaPay CRM webhook endpoint.
   *
   * `@Public()` because it authenticates by SIGNATURE, not by session — TagadaPay has no
   * cookie. That makes the signature check THE ENTIRE SECURITY BOUNDARY: without it,
   * anyone on the internet could POST `payment/succeeded` and mark any order paid. Hence
   * the forged-signature and tampered-body tests.
   *
   * The §4.1 sequence, in this exact order, and the order is not negotiable:
   *
   *   1. raw body present        -> 400 RAW_BODY_UNAVAILABLE
   *   2. signature header present-> 400 MISSING_SIGNATURE
   *   3. `sha256=` prefix        -> 400 INVALID_SIGNATURE
   *   4. HMAC, timingSafeEqual   -> 400 INVALID_SIGNATURE
   *   5. JSON.parse              -> 400 MALFORMED_BODY
   *   6. zod safeParse           -> 200 { unparsable }   (never a 400 — see below)
   *   7. freshness window        -> 200 { stale }
   *   8. dedupe inside the state transaction
   *   9. act
   *
   * Step 6 IS ITSELF DEDUPED, which is easy to miss because it precedes step 8. Its one
   * side effect — the operator alert — runs through `runOnceForEvent` keyed on the digest
   * of the signed bytes, so an unparsable delivery replayed a thousand times produces one
   * alert. Nothing on this route may write outside a dedupe transaction; that is the
   * whole property step 8 is claiming.
   *
   * Steps 1-4 are the security boundary. Steps 5-9 run only on bytes whose authenticity
   * is already established, which is why it is safe to parse at step 5 and to enforce the
   * replay window on a body-derived timestamp at step 7.
   *
   * From step 6 onward the answer is always 200, including for events we ignore, have
   * already seen, cannot correlate or cannot parse. A non-2xx makes TagadaPay retry, and
   * retrying something we will keep refusing is a retry storm, not a recovery.
   */
  @Public()
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiExcludeEndpoint()
  async handle(
    @Req() request: RawBodyRequest,
    @Headers("x-tagadapay-signature") signature: string | undefined,
  ): Promise<WebhookAck> {
    // --- 1. Raw body ------------------------------------------------------
    const rawBody = request.rawBody;

    if (!Buffer.isBuffer(rawBody)) {
      // Distinguished from a bad signature DELIBERATELY. This particular failure means
      // `rawBody: true` was lost from the bootstrap, and it presents as "every webhook
      // 400s" — the single most common webhook integration defect. A generic signature
      // error would send the next person debugging in exactly the wrong direction.
      this.logger.error(
        {},
        "Raw body unavailable — NestFactory must be created with { rawBody: true }",
      );
      throw new BadRequestException({
        code: "RAW_BODY_UNAVAILABLE",
        message: "Request body was not available in raw form",
      });
    }

    // --- 2. Header present ------------------------------------------------
    if (signature === undefined || signature.length === 0) {
      throw new BadRequestException({
        code: "MISSING_SIGNATURE",
        message: "Missing X-TagadaPay-Signature header",
      });
    }

    // --- 3 + 4. Scheme and HMAC ------------------------------------------
    // `verifyTagadaSignature` enforces the `sha256=` prefix and compares with
    // `crypto.timingSafeEqual`, never `===`. The reason is logged; the response is
    // generic, so an attacker probing signatures learns nothing from it.
    if (!verifyTagadaSignature(rawBody, signature, this.config.TAGADA_WEBHOOK_SECRET)) {
      this.logger.warn(
        { hasScheme: signature.startsWith("sha256=") },
        "Rejected TagadaPay webhook with an invalid signature",
      );
      throw new BadRequestException({
        code: "INVALID_SIGNATURE",
        message: "Signature verification failed",
      });
    }

    // --- 5. JSON ----------------------------------------------------------
    let decoded: unknown;

    try {
      decoded = JSON.parse(rawBody.toString("utf8"));
    } catch {
      this.logger.error({}, "TagadaPay webhook body verified but is not valid JSON");
      throw new BadRequestException({
        code: "MALFORMED_BODY",
        message: "Request body is not valid JSON",
      });
    }

    // --- 6. Schema --------------------------------------------------------
    const flattened = flattenTagadaEnvelope(decoded);
    const parsed = tagadaWebhookEnvelopeSchema.safeParse(flattened);

    if (!parsed.success) {
      // NEVER a 400, and never an unbounded write either: the digest of the exact signed
      // bytes is what makes the alert idempotent under replay. See `recordUnparsable`.
      await this.webhooks.recordUnparsable(
        digestOf(rawBody),
        parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
      );
      return { received: true, outcome: "unparsable" };
    }

    this.logUnknownEnvelopeKeys(flattened);

    // --- 6a. Settlement-critical self-contradiction -----------------------
    // A signed body that disagrees with ITSELF on the money or the order identity is
    // refused, not settled against whichever copy the flattener buried deepest. The alert
    // is deduped on the body digest; the ACK stays 200 so TagadaPay does not retry-storm a
    // payload we will keep refusing. See `recordConflicted`.
    const criticalConflicts = this.settlementCriticalConflicts(decoded, parsed.data.type);

    if (criticalConflicts.length > 0) {
      await this.webhooks.recordConflicted(digestOf(rawBody), criticalConflicts);
      return { received: true, outcome: "conflicted" };
    }

    // --- 7. Freshness -----------------------------------------------------
    if (this.isStale(parsed.data.occurredAt, parsed.data.createdAt)) {
      this.logger.warn(
        {
          eventType: parsed.data.type,
          occurredAt: parsed.data.occurredAt ?? null,
          createdAt: parsed.data.createdAt ?? null,
        },
        "TagadaPay webhook rejected as stale; outside the replay window",
      );
      return { received: true, outcome: "stale" };
    }

    this.warnIfReplayWindowUnenforceable(parsed.data);

    // --- 8 + 9. Dedupe inside the state transaction, then act -------------
    const outcome = await this.webhooks.handleEvent(parsed.data);

    this.logger.info(
      { eventType: parsed.data.type, outcome: outcome.status },
      "TagadaPay webhook processed",
    );

    return { received: true, outcome: outcome.status };
  }

  /**
   * No timestamp at all -> NOT stale. ANY timestamp outside the window -> stale.
   *
   * The check is conditional because no timestamp field is proven to exist on this plane
   * (§0 E7). Requiring one would reject every real delivery if TagadaPay ships none;
   * skipping it leaves ProviderEvent as the sole replay defence, which is exactly what
   * the comment on REPLAY_WINDOW_SECONDS says — and what
   * `warnIfReplayWindowUnenforceable` reports when it happens.
   *
   * EVERY timestamp present is checked, not just the preferred one. The previous form
   * read `occurredAt ?? createdAt`, so a body carrying a stale `occurredAt` beside a
   * fresh `createdAt` was judged on `occurredAt` — fine — but a body carrying a FRESH
   * `occurredAt` beside a `createdAt` from last year was waved through on the strength of
   * the field that happened to be first. Both are covered by the same HMAC, so neither is
   * more trustworthy than the other, and the conservative reading is that a body
   * containing any out-of-window timestamp is out of window.
   */
  private isStale(...timestamps: readonly (string | undefined)[]): boolean {
    return timestamps.some((timestamp) => {
      if (timestamp === undefined) {
        return false;
      }

      const at = Date.parse(timestamp);

      if (Number.isNaN(at)) {
        // The schema already enforced ISO-8601 with an offset, so this is unreachable in
        // practice. Treating it as fresh rather than stale keeps an unparseable timestamp
        // from silently dropping a real payment notification.
        return false;
      }

      return Math.abs(Date.now() - at) / 1000 > REPLAY_WINDOW_SECONDS;
    });
  }

  /**
   * Say so, once, when a state-changing event arrives with no timestamp to check.
   *
   * This is the honest report of a spec requirement that cannot be met on this plane: a
   * delivery with no body timestamp is replayable indefinitely at the transport layer,
   * and `provider_event` is the only thing standing behind it. Restricted to HANDLED
   * event types because an unhandled type is ACKed and dropped — nothing it could replay
   * would change any state.
   *
   * Deliberately a log line and not a rejection. Rejecting would mean refusing genuine
   * payment notifications on the strength of a field the SDK never promised, which
   * strands paid orders in AWAITING_PAYMENT — a far larger loss than the replay risk it
   * would close. Answering spike gate S1 is what actually closes this; this line is how
   * the answer arrives.
   */
  private warnIfReplayWindowUnenforceable(event: {
    readonly type: string;
    readonly occurredAt?: string | undefined;
    readonly createdAt?: string | undefined;
  }): void {
    if (
      warnedMissingTimestamp ||
      event.occurredAt !== undefined ||
      event.createdAt !== undefined ||
      !isHandledEventType(event.type)
    ) {
      return;
    }

    warnedMissingTimestamp = true;

    this.logger.warn(
      { eventType: event.type, windowSeconds: REPLAY_WINDOW_SECONDS },
      "TagadaPay delivered a state-changing event with no occurredAt/createdAt: the replay " +
        "window cannot be enforced on it and provider_event is the only replay defence " +
        "(spike gate S1)",
    );
  }

  /**
   * Report keys that carried DIFFERENT values at different envelope depths, and RETURN the
   * settlement-critical ones so `handle` can refuse to act on them.
   *
   * The flattener lets an inner layer win, which is the right default for a genuinely
   * nested event object. But a silent win on `amount`, `currency`, a correlation key or
   * `paymentId` would mean the §6 settlement check compared our total against whichever
   * copy sat deepest — a figure decided by layer depth, not by the schema — with nothing
   * refusing the ambiguity. `logUnknownEnvelopeKeys` cannot surface this: it suppresses
   * exactly the wrapper keys the layering rides on.
   *
   * So a NON-critical conflict is logged and tolerated (innermost value used), while a
   * SETTLEMENT-CRITICAL conflict is returned to `handle`, which refuses to settle and
   * alerts an operator (`recordConflicted`) instead. That matches the module's rule
   * everywhere else: an unresolved discrepancy about money never becomes a silent
   * settlement.
   *
   * Per delivery, not once per process: unlike an additive vendor field, this is a
   * property of the individual payload and the specific event has to be identifiable.
   */
  private settlementCriticalConflicts(decoded: unknown, eventType: string): readonly string[] {
    const conflicts = envelopeLayerConflicts(decoded);

    if (conflicts.length === 0) {
      return [];
    }

    const critical = conflicts.filter((key) => SETTLEMENT_CRITICAL_KEYS.includes(key));

    if (critical.length > 0) {
      this.logger.error(
        { eventType, conflicts, critical },
        "TagadaPay webhook disagreed with itself on a settlement-critical key across " +
          "envelope layers; refusing to act",
      );
      return critical;
    }

    this.logger.warn(
      { eventType, conflicts },
      "TagadaPay webhook repeated a key with different values across envelope layers; " +
        "the innermost value was used",
    );

    return [];
  }

  /**
   * Warn once per process per top-level key the envelope schema does not declare.
   *
   * The envelope is `.strip()`, not `.strict()` — the one recorded exception to
   * engineering rule 2, argued in full in `tagada-webhook.schemas.ts`. This is the
   * compensating control: an additive vendor field is visible in the logs within minutes
   * and breaks nothing, instead of rejecting every payment notification the day
   * TagadaPay adds a field.
   */
  private logUnknownEnvelopeKeys(flattened: Record<string, unknown>): void {
    for (const key of Object.keys(flattened)) {
      if (
        KNOWN_ENVELOPE_KEYS.includes(key) ||
        ENVELOPE_WRAPPER_KEYS.includes(key) ||
        warnedUnknownKeys.has(key)
      ) {
        continue;
      }

      warnedUnknownKeys.add(key);

      this.logger.warn(
        { key },
        "TagadaPay webhook carried an undeclared top-level key; it was dropped at the boundary",
      );
    }
  }
}
