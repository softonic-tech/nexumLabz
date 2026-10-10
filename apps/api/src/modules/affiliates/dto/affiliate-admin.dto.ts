import { z } from "zod";
import { countryCodeSchema, emailSchema, paginationQuerySchema } from "@nexum/contracts";

/**
 * Admin affiliate CRUD DTOs.
 *
 * DEFINED LOCALLY, matching `discount-admin.dto.ts`'s own note: promoting
 * these into @nexum/contracts belongs to the ts-rest router pass. Every
 * schema is `.strict()`.
 */

/** Basis points, 1500 = 15%. Omitted on create → the column default (15%). */
const commissionBpsSchema = z.number().int().min(0).max(10_000);

export const createAffiliateSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    country: countryCodeSchema,
    socialHandle: z.string().trim().min(1).max(200),
    email: emailSchema,
    commissionBps: commissionBpsSchema.optional(),
  })
  .strict();

export type CreateAffiliateDto = z.infer<typeof createAffiliateSchema>;

/** Every field individually optional; an omitted field is untouched. There is nothing nullable to clear — every field on this row is required. */
export const updateAffiliateSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    country: countryCodeSchema.optional(),
    socialHandle: z.string().trim().min(1).max(200).optional(),
    email: emailSchema.optional(),
    commissionBps: commissionBpsSchema.optional(),
  })
  .strict();

export type UpdateAffiliateDto = z.infer<typeof updateAffiliateSchema>;

export const listAffiliatesQuerySchema = paginationQuerySchema
  .extend({
    /** Same enum+transform idiom `listDiscountsQuerySchema` uses — `z.coerce.boolean()` is truthiness, not parsing. */
    includeDeleted: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .default("false"),
  })
  .strict();

export type ListAffiliatesQuery = z.infer<typeof listAffiliatesQuerySchema>;

/**
 * The admin view of an affiliate, INCLUDING derived stats.
 *
 * `redemptionCount` (paid attributed orders)/`revenueMinor` are NOT stored columns — see
 * `AffiliateAdminService`'s own doc comment for exactly which order statuses
 * they count and why. `discountCodes` is every LIVE coupon currently
 * assigned to this affiliate (an affiliate may hold more than one — see the
 * `Discount.affiliateId` field's own comment for why).
 *
 * `hasLogin` mirrors `Affiliate.customerId !== null` — whether an admin has
 * activated a partner dashboard login for this row. The email a login uses
 * is always this row's own `email`; there is no separate login-email field.
 */
export interface AdminAffiliate {
  readonly id: string;
  readonly name: string;
  readonly country: string;
  readonly socialHandle: string;
  readonly email: string;
  readonly discountCodes: readonly string[];
  readonly redemptionCount: number;
  /** Minor units, the store's currency. Summed across every counted order — see the service's own doc comment. */
  readonly revenueMinor: number;
  readonly commissionBps: number;
  /** Sum of each counted order's own rounded commission — equals the sum of `sales[].commissionMinor`. */
  readonly commissionMinor: number;
  /** Per-order attribution is included only on the detail response. */
  readonly sales?: readonly AffiliateSale[];
  readonly hasLogin: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}

export interface AffiliateSale {
  readonly orderNumber: string;
  readonly discountCode: string;
  readonly revenueMinor: number;
  /** `revenueMinor` × the affiliate's `commissionBps`, rounded half-up per order. */
  readonly commissionMinor: number;
  readonly placedAt: string;
}

/** Response from activating (or re-notifying) a partner's dashboard login. */
export interface PartnerLoginStatus {
  readonly active: boolean;
  readonly email: string;
}

/**
 * The partner sees only their own codes and attributed order-level sales.
 */
export interface PartnerStats {
  readonly discountCodes: readonly string[];
  readonly redemptionCount: number;
  readonly revenueMinor: number;
  readonly commissionBps: number;
  readonly commissionMinor: number;
  readonly sales: readonly AffiliateSale[];
}
