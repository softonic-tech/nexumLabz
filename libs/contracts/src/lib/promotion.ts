import { z } from "zod";
import { isoDateTimeSchema } from "./common";

/**
 * A store-wide promotion, as the API runs it.
 *
 * Today there is exactly one kind: BUY_ONE_GET_ONE (the client's "Black Month
 * 2x1", November 2026). Every unit of a catalogue product bought comes with a
 * second unit of the same variant free — packs included, add-ons (the free
 * bacteriostatic water, syringes, wipes) excluded. The API computes the free
 * units (`cartItemSchema.freeQuantity`) and writes them onto the order as
 * zero-priced lines; the storefront only displays what it is told.
 *
 * `endsAt` is the real end of the promotion. Anything that counts down counts
 * down to this instant.
 */
export const promotionKindSchema = z.enum(["BUY_ONE_GET_ONE"]);

export type PromotionKind = z.infer<typeof promotionKindSchema>;

export const promotionSchema = z
  .object({
    kind: promotionKindSchema,
    startsAt: isoDateTimeSchema,
    endsAt: isoDateTimeSchema,
  })
  .strict();

export type Promotion = z.infer<typeof promotionSchema>;

/** `GET /v1/promotions/current`: the promotion running now, or null. */
export const currentPromotionResponseSchema = z
  .object({
    promotion: promotionSchema.nullable(),
  })
  .strict();

export type CurrentPromotionResponse = z.infer<typeof currentPromotionResponseSchema>;
