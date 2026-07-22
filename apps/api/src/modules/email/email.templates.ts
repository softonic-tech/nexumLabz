import { z } from "zod";
import {
  emailSchema,
  isoDateTimeSchema,
  moneySchema,
  type EmailTemplateKey,
} from "@nexum/contracts";

/**
 * TYPED TEMPLATE PAYLOADS.
 *
 * The spec's `SendEmailInput.data` is `Readonly<Record<string, unknown>>` —
 * necessarily so, because the transport port must not know the template
 * vocabulary. That looseness stops HERE: every send in the platform goes
 * through EmailService, which is generic over the template key and accepts only
 * that key's payload. Handing an order-confirmation payload to `verify-email`
 * is a COMPILE error, not a mail with `undefined` in the subject line.
 *
 * The registry below is `satisfies Record<EmailTemplateKey, ...>`, so adding a
 * key to `emailTemplateKeySchema` in @nexum/contracts without adding a payload
 * here fails the build. A runtime "unknown template" branch cannot exist,
 * because the compiler proves the map is total.
 *
 * Every schema is `.strict()`: an unknown key is a rejected payload, not a
 * silently-dropped field. That matters more than usual here because payloads
 * are assembled from order aggregates, and a stray `passwordHash` spread into
 * a template context would be rendered into an email and stored at the
 * provider.
 */

/** A single order line as it appears in a customer-facing email. */
const emailOrderLineSchema = z
  .object({
    name: z.string().min(1).max(200),
    /** Variant/size, e.g. "60 caps". Absent for single-variant products. */
    variantName: z.string().max(120).optional(),
    quantity: z.number().int().min(1).max(10_000),
    unitPrice: moneySchema,
    lineTotal: moneySchema,
  })
  .strict();

export type EmailOrderLine = z.infer<typeof emailOrderLineSchema>;

/** Order number in the rendered `NX-YYYY-NNNNNN` form, never the internal UUID. */
const orderNumberSchema = z
  .string()
  .regex(/^NX-\d{4}-\d{6}$/, "Order number must look like NX-2026-000123");

/**
 * Recipient first name.
 *
 * Deliberately permissive on CONTENT (names contain apostrophes, hyphens and
 * every script) and strict on LENGTH. Sanitisation is not attempted here: the
 * renderer escapes structurally, so a name containing `<script>` is safe by
 * construction rather than by a blocklist that will always miss a case.
 */
const firstNameSchema = z.string().min(1).max(120);

/**
 * A link that will be rendered into an `href`.
 *
 * `.url()` alone is NOT enough: zod backs it with `new URL()`, and
 * `new URL("javascript:alert(1)")` parses successfully. Every link in these
 * payloads is built from config + our own ids today, but "today" is exactly the
 * assumption that decays — a return URL echoed from a request would sail
 * through a bare `.url()`. Refined here, and independently re-checked in the
 * renderer's `safeUrl`, so neither layer is load-bearing alone.
 */
const urlSchema = z
  .string()
  .url()
  .max(2048)
  .refine(
    (value) => {
      try {
        const { protocol } = new URL(value);
        return protocol === "http:" || protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "Link must be an http(s) URL" },
  );

export const verifyEmailPayloadSchema = z
  .object({
    firstName: firstNameSchema,
    verifyUrl: urlSchema,
    expiresInHours: z.number().int().min(1).max(168),
  })
  .strict();

export const resetPasswordPayloadSchema = z
  .object({
    firstName: firstNameSchema,
    resetUrl: urlSchema,
    expiresInMinutes: z.number().int().min(1).max(1440),
  })
  .strict();

export const orderConfirmationPayloadSchema = z
  .object({
    firstName: firstNameSchema,
    orderNumber: orderNumberSchema,
    placedAt: isoDateTimeSchema,
    lines: z.array(emailOrderLineSchema).min(1).max(200),
    subtotal: moneySchema,
    discountTotal: moneySchema,
    shippingTotal: moneySchema,
    taxTotal: moneySchema,
    grandTotal: moneySchema,
    orderUrl: urlSchema,
  })
  .strict();

export const paymentReceiptPayloadSchema = z
  .object({
    firstName: firstNameSchema,
    orderNumber: orderNumberSchema,
    /** Allocated at PAID only, gap-free (spec §13). Hence required here. */
    invoiceNumber: z.string().min(1).max(40),
    paidAt: isoDateTimeSchema,
    amountPaid: moneySchema,
    /** Card metadata is display-only. A PAN never reaches this process. */
    cardBrand: z.string().max(40).optional(),
    cardLast4: z.string().regex(/^\d{4}$/).optional(),
    invoiceUrl: urlSchema,
  })
  .strict();

export const paymentFailedPayloadSchema = z
  .object({
    firstName: firstNameSchema,
    orderNumber: orderNumberSchema,
    /**
     * A human-readable decline reason, already mapped from the gateway's
     * `failureCode` by the payments module. Never the raw provider error —
     * those carry internal ids.
     */
    reason: z.string().min(1).max(300),
    retryUrl: urlSchema,
  })
  .strict();

export const shippingConfirmationPayloadSchema = z
  .object({
    firstName: firstNameSchema,
    orderNumber: orderNumberSchema,
    carrier: z.string().min(1).max(80),
    trackingNumber: z.string().min(1).max(80),
    trackingUrl: urlSchema,
    shippedAt: isoDateTimeSchema,
    lines: z.array(emailOrderLineSchema).min(1).max(200),
  })
  .strict();

export const deliveryConfirmationPayloadSchema = z
  .object({
    firstName: firstNameSchema,
    orderNumber: orderNumberSchema,
    deliveredAt: isoDateTimeSchema,
    orderUrl: urlSchema,
  })
  .strict();

export const refundConfirmationPayloadSchema = z
  .object({
    firstName: firstNameSchema,
    orderNumber: orderNumberSchema,
    refundAmount: moneySchema,
    reason: z.string().min(1).max(300),
    refundedAt: isoDateTimeSchema,
    /** Partial refunds must say so, or the customer reads it as a full one. */
    isPartial: z.boolean(),
  })
  .strict();

export const orderCancelledPayloadSchema = z
  .object({
    firstName: firstNameSchema,
    orderNumber: orderNumberSchema,
    reason: z.string().min(1).max(300),
    cancelledAt: isoDateTimeSchema,
  })
  .strict();

/**
 * Internal alert. Goes to staff, never to a customer, so it may carry the
 * customer's email — which is precisely why it must never be sent with a
 * customer address as the recipient. EmailService cannot enforce that; the
 * orders module supplies the staff address from config.
 */
export const adminNewOrderPayloadSchema = z
  .object({
    orderNumber: orderNumberSchema,
    customerEmail: emailSchema,
    itemCount: z.number().int().min(1).max(10_000),
    grandTotal: moneySchema,
    placedAt: isoDateTimeSchema,
    adminUrl: urlSchema,
  })
  .strict();

export const contactAutoreplyPayloadSchema = z
  .object({
    name: z.string().min(1).max(200),
    subject: z.string().min(1).max(300),
    /** Quotable reference so support can find the message without a PII search. */
    referenceId: z.string().min(1).max(64),
  })
  .strict();

/**
 * The STAFF copy of a contact submission.
 *
 * `message` is capped at the same 5000 characters the request schema enforces,
 * so a submission that passed validation can always be rendered — a template
 * with a tighter bound than its producer is a mail that silently fails to send
 * for exactly the long messages someone took the trouble to write.
 */
export const contactReceivedPayloadSchema = z
  .object({
    referenceId: z.string().min(1).max(64),
    name: z.string().min(1).max(200),
    /** The submitter's address. Staff reply to it; it is never the `to:`. */
    replyTo: z.string().email().max(254),
    subject: z.string().min(1).max(300),
    message: z.string().min(1).max(5_000),
    submittedAt: z.string().min(1).max(40),
  })
  .strict();

/**
 * THE registry. `satisfies` (not an annotation) so each entry keeps its precise
 * schema type for `z.infer` below, while the totality check still runs.
 */
export const EMAIL_TEMPLATE_PAYLOADS = {
  "verify-email": verifyEmailPayloadSchema,
  "reset-password": resetPasswordPayloadSchema,
  "order-confirmation": orderConfirmationPayloadSchema,
  "payment-receipt": paymentReceiptPayloadSchema,
  "payment-failed": paymentFailedPayloadSchema,
  "shipping-confirmation": shippingConfirmationPayloadSchema,
  "delivery-confirmation": deliveryConfirmationPayloadSchema,
  "refund-confirmation": refundConfirmationPayloadSchema,
  "order-cancelled": orderCancelledPayloadSchema,
  "admin-new-order": adminNewOrderPayloadSchema,
  "contact-autoreply": contactAutoreplyPayloadSchema,
  "contact-received": contactReceivedPayloadSchema,
} as const satisfies Record<EmailTemplateKey, z.ZodTypeAny>;

export type EmailTemplateRegistry = typeof EMAIL_TEMPLATE_PAYLOADS;

/** The payload type for one template key. This is what makes sends type-safe. */
export type EmailPayloadFor<K extends EmailTemplateKey> = z.infer<
  EmailTemplateRegistry[K]
>;

/**
 * Templates whose recipient is staff, not a customer.
 *
 * Used by the suppression check: a bounce on a customer address must never
 * silence the internal new-order alert, and an operational alert is not
 * marketing mail that a recipient can opt out of.
 */
export const INTERNAL_TEMPLATE_KEYS: ReadonlySet<EmailTemplateKey> = new Set<
  EmailTemplateKey
>(["admin-new-order", "contact-received"]);

/**
 * Templates that must reach the recipient even if the address previously
 * bounced, because withholding them breaks account recovery entirely.
 *
 * A suppressed address still blocks marketing and order mail (sending to a hard
 * bounce destroys sender reputation for every other customer), but a password
 * reset the user just requested is different: they are actively waiting for it,
 * and a bounce list entry from six months ago must not lock them out.
 */
export const SUPPRESSION_EXEMPT_TEMPLATE_KEYS: ReadonlySet<EmailTemplateKey> =
  new Set<EmailTemplateKey>(["verify-email", "reset-password"]);

type PayloadParser<K extends EmailTemplateKey> = (input: unknown) => EmailPayloadFor<K>;

/**
 * Parsers as a MAPPED type rather than a lookup on the schema registry.
 *
 * Going through `EMAIL_TEMPLATE_PAYLOADS[key].parse(...)` for a generic key
 * forces the schema to be widened to `z.ZodTypeAny`, whose `.parse` returns
 * `any` — which would smuggle exactly the type the workspace bans back into the
 * one place every email payload passes through. Each entry below closes over
 * its own concrete schema, so `.parse` returns that schema's precise output and
 * no cast is needed anywhere in the chain.
 */
const PAYLOAD_PARSERS: { [K in EmailTemplateKey]: PayloadParser<K> } = {
  "verify-email": (input) => verifyEmailPayloadSchema.parse(input),
  "reset-password": (input) => resetPasswordPayloadSchema.parse(input),
  "order-confirmation": (input) => orderConfirmationPayloadSchema.parse(input),
  "payment-receipt": (input) => paymentReceiptPayloadSchema.parse(input),
  "payment-failed": (input) => paymentFailedPayloadSchema.parse(input),
  "shipping-confirmation": (input) => shippingConfirmationPayloadSchema.parse(input),
  "delivery-confirmation": (input) => deliveryConfirmationPayloadSchema.parse(input),
  "refund-confirmation": (input) => refundConfirmationPayloadSchema.parse(input),
  "order-cancelled": (input) => orderCancelledPayloadSchema.parse(input),
  "admin-new-order": (input) => adminNewOrderPayloadSchema.parse(input),
  "contact-autoreply": (input) => contactAutoreplyPayloadSchema.parse(input),
  "contact-received": (input) => contactReceivedPayloadSchema.parse(input),
};

/** Parse an untrusted payload against its template's schema. Throws ZodError. */
export function parseTemplatePayload<K extends EmailTemplateKey>(
  templateKey: K,
  payload: unknown,
): EmailPayloadFor<K> {
  const parser: PayloadParser<K> = PAYLOAD_PARSERS[templateKey];
  return parser(payload);
}
