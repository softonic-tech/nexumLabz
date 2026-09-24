import { z } from "zod";
import { countryCodeSchema, idSchema, isoDateTimeSchema } from "./common";
import { shippingDeliveryTypeSchema } from "./enums";
import { currencyCodeSchema, nonNegativeMinorSchema } from "./money";

/**
 * Staff-side fulfilment and shipping configuration — Sendcloud spec
 * `docs/superpowers/specs/2026-09-24-sendcloud-shipping.md` §3.6, §5, §7a.
 *
 * Request schemas are `.strict()` like every other request in this lib. Nothing
 * here accepts an amount the CUSTOMER pays except the rate's own `priceGross`,
 * which is staff configuration, not a checkout input.
 */

// ---------------------------------------------------------------------------
// Labels — `POST /v1/admin/fulfilment/labels` and `.../labels/print`
// ---------------------------------------------------------------------------

/** No id twice: a duplicated id in a bulk request is a client bug, not a request for two labels. */
function uniqueIds(max: number) {
  return z
    .array(idSchema)
    .min(1)
    .max(max)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: "orderIds must not contain duplicates",
    });
}

/**
 * Generate labels for up to 100 orders (one is the single-order case). The
 * endpoint enqueues one outbox job per accepted order and answers immediately;
 * it is idempotent under an `Idempotency-Key`.
 */
export const bulkLabelRequestSchema = z
  .object({
    orderIds: uniqueIds(100),
  })
  .strict();

export type BulkLabelRequest = z.infer<typeof bulkLabelRequestSchema>;

/**
 * Why an order in a bulk request was NOT enqueued. Each needs a different staff
 * action, which is why they are distinct:
 *  - NOT_PAID          — not PAID (or FULFILLING with no active shipment).
 *  - ALREADY_LABELLED  — it already has an active Sendcloud shipment.
 *  - RATE_NOT_MAPPED   — its method has no Sendcloud option: ship it by hand.
 *  - NOT_FOUND         — no such order.
 */
export const bulkLabelSkipReasonSchema = z.enum([
  "NOT_PAID",
  "ALREADY_LABELLED",
  "RATE_NOT_MAPPED",
  "NOT_FOUND",
]);
export type BulkLabelSkipReason = z.infer<typeof bulkLabelSkipReasonSchema>;

/**
 * The split. `accepted` holds ORDER NUMBERS (what staff read in the toast).
 * A skipped entry also carries the request's `orderId`, because a NOT_FOUND
 * order has no number to report — `orderNumber` is null exactly then.
 */
export const bulkLabelResultSchema = z
  .object({
    accepted: z.array(z.string()),
    skipped: z.array(
      z
        .object({
          orderId: idSchema,
          orderNumber: z.string().nullable(),
          reason: bulkLabelSkipReasonSchema,
        })
        .strict(),
    ),
  })
  .strict();

export type BulkLabelResult = z.infer<typeof bulkLabelResultSchema>;

/**
 * One merged PDF of the orders' STORED labels, in request order. Up to 200 —
 * the merge is local (no vendor call), so the cap is about response size only.
 */
export const printLabelsRequestSchema = z
  .object({
    orderIds: uniqueIds(200),
  })
  .strict();

export type PrintLabelsRequest = z.infer<typeof printLabelsRequestSchema>;

// ---------------------------------------------------------------------------
// Shipping zones and rates admin — `/v1/admin/shipping/*` (spec §7a)
// ---------------------------------------------------------------------------

export const shippingStrategySchema = z.enum(["FLAT", "WEIGHT", "PRICE"]);
export type ShippingStrategy = z.infer<typeof shippingStrategySchema>;

/** Both locales required: a rate is rendered on the last page before payment. */
export const shippingRateNameSchema = z
  .object({
    es: z.string().trim().min(1).max(120),
    en: z.string().trim().min(1).max(120),
  })
  .strict();

export type ShippingRateName = z.infer<typeof shippingRateNameSchema>;

const carrierCodeSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9_]+$/, "Carrier code must be a Sendcloud carrier code, e.g. inpost_es");

const sendcloudOptionCodeSchema = z.string().trim().min(1).max(128);

const transitDaysSchema = z.number().int().min(0).max(60);

export const shippingZoneSchema = z
  .object({
    id: idSchema,
    name: z.string().max(120),
    countryCodes: z.array(countryCodeSchema),
    sortOrder: z.number().int(),
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  })
  .strict();

export type ShippingZone = z.infer<typeof shippingZoneSchema>;

/** A rate as staff see it — INCLUDING the internal Sendcloud option code. */
export const adminShippingRateSchema = z
  .object({
    id: idSchema,
    zoneId: idSchema,
    name: shippingRateNameSchema,
    strategy: shippingStrategySchema,
    /** WEIGHT: grams. PRICE: minor units. Inclusive lower / exclusive upper. */
    minValue: z.number().int().min(0).nullable(),
    maxValue: z.number().int().min(0).nullable(),
    /** VAT-inclusive, integer minor units — what the customer pays. */
    priceGross: nonNegativeMinorSchema,
    currency: currencyCodeSchema,
    freeOverSubtotal: nonNegativeMinorSchema.nullable(),
    isActive: z.boolean(),
    deliveryType: shippingDeliveryTypeSchema,
    carrierCode: z.string().max(64).nullable(),
    sendcloudOptionCode: z.string().max(128).nullable(),
    transitDaysMin: transitDaysSchema.nullable(),
    transitDaysMax: transitDaysSchema.nullable(),
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  })
  .strict();

export type AdminShippingRate = z.infer<typeof adminShippingRateSchema>;

export const adminShippingZoneDetailSchema = shippingZoneSchema
  .extend({
    rates: z.array(adminShippingRateSchema),
  })
  .strict();

export type AdminShippingZoneDetail = z.infer<typeof adminShippingZoneDetailSchema>;

export const adminShippingZoneListSchema = z
  .object({
    zones: z.array(adminShippingZoneDetailSchema),
  })
  .strict();

export type AdminShippingZoneList = z.infer<typeof adminShippingZoneListSchema>;

const zoneFields = {
  name: z.string().trim().min(1).max(120),
  /**
   * The countries this zone serves. A country may belong to ONE active zone
   * only — that is a cross-row rule, enforced by the service, not here.
   */
  countryCodes: z
    .array(countryCodeSchema)
    .max(60)
    .refine((codes) => new Set(codes).size === codes.length, {
      message: "countryCodes must not contain duplicates",
    }),
  sortOrder: z.number().int().min(0).max(10_000),
};

export const createShippingZoneSchema = z
  .object({
    ...zoneFields,
    sortOrder: zoneFields.sortOrder.default(0),
  })
  .strict();

export type CreateShippingZone = z.infer<typeof createShippingZoneSchema>;

export const updateShippingZoneSchema = z.object(zoneFields).partial().strict();

export type UpdateShippingZone = z.infer<typeof updateShippingZoneSchema>;

const rateFields = {
  name: shippingRateNameSchema,
  strategy: shippingStrategySchema,
  minValue: z.number().int().min(0).nullable(),
  maxValue: z.number().int().min(0).nullable(),
  priceGross: nonNegativeMinorSchema,
  currency: currencyCodeSchema,
  freeOverSubtotal: nonNegativeMinorSchema.nullable(),
  isActive: z.boolean(),
  deliveryType: shippingDeliveryTypeSchema,
  carrierCode: carrierCodeSchema.nullable(),
  sendcloudOptionCode: sendcloudOptionCodeSchema.nullable(),
  transitDaysMin: transitDaysSchema.nullable(),
  transitDaysMax: transitDaysSchema.nullable(),
};

type RateFieldsInput = {
  readonly minValue?: number | null | undefined;
  readonly maxValue?: number | null | undefined;
  readonly transitDaysMin?: number | null | undefined;
  readonly transitDaysMax?: number | null | undefined;
  readonly deliveryType?: "HOME" | "SERVICE_POINT" | undefined;
  readonly carrierCode?: string | null | undefined;
};

/**
 * Rules that hold WITHIN one request body. On a PATCH they check only what the
 * body itself carries; the service re-checks the merged row, since a PATCH of
 * `maxValue` alone can still invert the stored `minValue`.
 */
function refineRate(rate: RateFieldsInput, ctx: z.RefinementCtx): void {
  if (
    typeof rate.minValue === "number" &&
    typeof rate.maxValue === "number" &&
    rate.minValue >= rate.maxValue
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["maxValue"],
      message: "maxValue must be greater than minValue",
    });
  }
  if (
    typeof rate.transitDaysMin === "number" &&
    typeof rate.transitDaysMax === "number" &&
    rate.transitDaysMin > rate.transitDaysMax
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["transitDaysMax"],
      message: "transitDaysMax must not be less than transitDaysMin",
    });
  }
  // A pickup-point method with no carrier cannot search points — the checkout
  // would offer a method nobody can complete.
  if (rate.deliveryType === "SERVICE_POINT" && rate.carrierCode === null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["carrierCode"],
      message: "A SERVICE_POINT rate needs a carrierCode to search pickup points",
    });
  }
}

export const createShippingRateSchema = z
  .object({
    ...rateFields,
    minValue: rateFields.minValue.default(null),
    maxValue: rateFields.maxValue.default(null),
    currency: rateFields.currency.default("EUR"),
    freeOverSubtotal: rateFields.freeOverSubtotal.default(null),
    isActive: rateFields.isActive.default(true),
    deliveryType: rateFields.deliveryType.default("HOME"),
    carrierCode: rateFields.carrierCode.default(null),
    sendcloudOptionCode: rateFields.sendcloudOptionCode.default(null),
    transitDaysMin: rateFields.transitDaysMin.default(null),
    transitDaysMax: rateFields.transitDaysMax.default(null),
  })
  .strict()
  .superRefine(refineRate);

export type CreateShippingRate = z.infer<typeof createShippingRateSchema>;

export const updateShippingRateSchema = z
  .object(rateFields)
  .partial()
  .strict()
  .superRefine(refineRate);

export type UpdateShippingRate = z.infer<typeof updateShippingRateSchema>;

// ---------------------------------------------------------------------------
// `GET /v1/admin/shipping/sendcloud-options?country=` — the rate editor's
// option picker, proxied from Sendcloud's `POST /shipping-options`.
// ---------------------------------------------------------------------------

export const sendcloudOptionsQuerySchema = z
  .object({
    country: countryCodeSchema,
  })
  .strict();

export type SendcloudOptionsQuery = z.infer<typeof sendcloudOptionsQuerySchema>;

export const sendcloudShippingOptionSchema = z
  .object({
    /** What goes into `sendcloudOptionCode`. */
    code: z.string().max(128),
    name: z.string().max(200),
    carrierCode: z.string().max(64),
    carrierName: z.string().max(120),
    /** Sendcloud's `functionalities.last_mile` (`service_point`, `home_delivery`, …). */
    lastMile: z.string().max(64).nullable(),
    requiresServicePoint: z.boolean(),
    /** Address fields the carrier demands (`to_email`, `to_telephone`, …). */
    requiredFields: z.array(z.string().max(64)),
    /**
     * The MERCHANT'S cost for a 500 g parcel, integer minor units — never what
     * the customer pays (spec §3.1). Null when Sendcloud quotes nothing.
     */
    merchantCost: nonNegativeMinorSchema.nullable(),
    currency: currencyCodeSchema.nullable(),
  })
  .strict();

export type SendcloudShippingOption = z.infer<typeof sendcloudShippingOptionSchema>;

export const sendcloudOptionsResponseSchema = z
  .object({
    country: countryCodeSchema,
    options: z.array(sendcloudShippingOptionSchema),
  })
  .strict();

export type SendcloudOptionsResponse = z.infer<typeof sendcloudOptionsResponseSchema>;
